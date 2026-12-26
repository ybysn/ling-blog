---
title: 幂等性与重试设计
slug: idempotency-and-retry
date: 2026-07-23
description: 分布式系统里重试无处不在，幂等是安全重试的前提：接口分类、幂等键实现与退避策略详解。
category: 系统设计
tags: [幂等性, 重试, 分布式]
---

用户点了一次付款，网络抖了一下，钱被扣了两次——这类事故的根源常常不是代码写错，而是重试与幂等没有被放在一起考虑。超时既可能是请求没送到，也可能是执行成功而响应丢了，调用方分辨不出，只能再试一次。接口按幂等性怎么分类、幂等键与唯一约束如何兜底、退避与重试次数该怎么设，这些决定了一个分布式系统出错时是自动恢复，还是自动把故障放大。

## 为什么重试和幂等必须一起谈

分布式系统的每一次远程调用都可能失败，而失败的语义天生模糊：**超时 ≠ 失败**。请求可能已经执行成功，只是响应没能回来；也可能压根没到达。调用方只能选择重试，而重试意味着**同一操作可能执行两次**。

如果操作不幂等，重试就是事故制造机：用户点一次支付，网络抖动重试，扣两次款。反过来，如果每个操作都幂等，失败处理就退化为“安全地再试一次”——大幅简化设计。所以有一条实践铁律：**任何可能被重试的路径，必须幂等**。

先分清概念：

- **幂等（idempotent）**：同一操作执行一次和执行多次，系统状态相同。HTTP PUT/DELETE 是典型（DELETE /users/1 执行两次，第二次也是“已删除”这个终态）。
- **去重（deduplication）**：识别并丢弃重复的请求，是实现幂等的一种手段。
- **重试（retry）**：调用方对失败/超时操作的再次尝试。
- **恰好一次（exactly-once）**：营销话术居多。工程上能做的是 **at-least-once 投递 + 幂等消费 = 效果上的一次**。

## 接口的幂等性分类

设计系统前，先盘点每个接口落在哪一类：

| 类型 | 例子 | 重试后果 | 处理策略 |
|---|---|---|---|
| 天然幂等 | 读接口、DELETE、SET flag=true | 无副作用 | 随便重试 |
| 条件幂等 | UPDATE users SET name='x' | 同值重复写无害 | 但“balance = balance - 100”不幂等 |
| 非幂等 | INSERT 订单、POST 创建、扣款 | 每次重试都新建/多扣 | 必须设计幂等键 |

注意 SQL 层面的差异：

```sql
-- 不幂等：每次执行都再减 100
UPDATE account SET balance = balance - 100 WHERE id = 1;

-- 幂等：写固定值，重复执行结果一致
UPDATE account SET version = 5 WHERE id = 1;

-- 天然防重的唯一键：第二次 INSERT 直接报错
INSERT INTO payment_order (idempotency_key, amount) VALUES ('ord-123', 100);
-- idempotency_key 上有 UNIQUE 约束
```

唯一约束是数据库层最可靠的幂等防线：不依赖应用逻辑、不怕并发、冲突时直接拒绝。配合“冲突时查询已有记录并返回其结果”，就构成了完整的幂等创建流程。

## 幂等键的标准实现

思路：客户端为每个“逻辑操作”生成一个唯一 ID（幂等键），服务端记录这个键的处理结果，重复请求直接返回上次结果。

```java
// 服务端幂等处理骨架（配合数据库唯一约束兜底）
public PaymentResult pay(PayRequest req) {
    // 1. 先查幂等表
    IdempotentRecord rec = idempotentMapper
            .findByKey(req.getIdempotencyKey());
    if (rec != null) {
        return rec.getResult();   // 已处理过，直接返回上次结果
    }

    // 2. 插入幂等记录（唯一约束防并发重复）
    try {
        idempotentMapper.insertPending(req.getIdempotencyKey());
    } catch (DuplicateKeyException e) {
        // 并发重复请求：等待首个请求完成或轮询其结果
        return waitForResult(req.getIdempotencyKey());
    }

    // 3. 执行业务（扣款、记账……）
    try {
        PaymentResult result = doPay(req);
        idempotentMapper.updateSuccess(
                req.getIdempotencyKey(), result);
        return result;
    } catch (Exception e) {
        idempotentMapper.updateFailed(req.getIdempotencyKey());
        throw e;   // 失败标记很重要：让同 key 的重试可以真正重跑，而不是永远等
    }
}
```

几个必须想清楚的细节：

**幂等键的生成时机和粒度**。HTTP 场景用 `Idempotency-Key` 头（Stripe 的做法），键由客户端生成、在重试时**复用同一个键**——这是成败关键。粒度要对应“用户的一次逻辑操作”：用户点两次“支付”按钮是两次操作（不同键），系统超时自动重试是一次操作（同键）。前端生成 UUID 存 sessionStorage、进入支付流程时预分配，是常见做法。

**中间态与超时**。处理中（pending）状态要有 TTL：执行者崩溃后卡在 pending 的键，重试请求要能判断“超过 N 秒未完成则接管重跑”或“返回处理中请稍候”。这一步设计不好，就会出现“永远 pending”的僵尸请求。

**失败结果是否缓存**。业务校验失败（余额不足）缓存下来直接返回，合理；系统异常（DB 超时）不缓存，允许重试。两种“失败”要分开处理。

**幂等表与业务表的一致性**。插入幂等记录和执行业务要在一个本地事务里（或幂等记录先行且可回滚），否则“记了键没做事”和“做了事没记键”都会出现。

## 消费场景：去重表还是偏移量

消息队列的重试和投递语义：

**at-least-once 投递是常态**。Kafka、RocketMQ 都可能重复投递（生产者重试、消费者提交位移失败）。消费者必须幂等，手段按代价排序：

1. **数据库唯一键**：把消息 ID（或业务键）作为唯一约束插入，冲突即丢弃。简单可靠，适合写库型消费者。
2. **去重表**：处理成功后记消息 ID + 已处理标记，处理前先查。多一次查询，但不依赖业务表结构。
3. **Redis SETNX**：性能好，但 Redis 故障时降级策略要想好（拒绝消费还是容忍重复）。
4. **状态机**：订单状态从“待支付”到“已支付”只允许单向流转，重复消息撞在状态机上自然无效。业务允许时这是最优雅的方案，因为它不引入任何额外存储。

## 重试策略：怎么试才安全

有了幂等，重试才有资格谈策略。三个维度：

**退避（backoff）**。立即重试等于给故障系统补刀。固定间隔或指数退避：

```python
import time
import random

def call_with_retry(fn, max_attempts=5, base=0.1, cap=10.0):
    for attempt in range(max_attempts):
        try:
            return fn()
        except TransientError:
            if attempt == max_attempts - 1:
                raise
            backoff = min(cap, base * (2 ** attempt))
            # 抖动：避免同步重试形成的“重试风暴”
            sleep = backoff * random.uniform(0.5, 1.5)
            time.sleep(sleep)
```

**抖动（jitter）**不可省略：上千个客户端在同一毫秒超时、同步指数退避，重试流量会像方波一样周期性冲击服务，把还在喘息的服务再次打倒。全抖动（uniform 0~backoff）或等抖动（backoff/2 + random(0, backoff/2)）都比纯指数退避表现好，AWS 的 Exponential Backoff and Jitter 一文有实测数据。

**重试预算**。重试流量要设上限（如重试占比不超过 10%），超预算宁可快速失败。否则重试放大流量（1 次失败变 3 次请求），级联故障里雪上加霜。gRPC 的重试策略有 perAttemptTimeout 和总 deadline 双重限制，就是为了这个。

**哪些错该重试**。可重试：超时、连接拒绝、503、限流（429，配合对方给的 Retry-After）。不该重试：400/401/403（请求本身有问题，重试一万次也一样）、明确返回的业务失败。把不可重试错误也放进重试循环，既浪费资源又拖慢用户感知的失败。

| 错误类型 | 例子 | 重试 | 说明 |
|---|---|---|---|
| 瞬态 | 超时、连接重置、503 | 是 | 指数退避 + 抖动 |
| 限流 | 429 | 是 | 尊重 Retry-After |
| 请求错误 | 400、401、404 | 否 | 修请求，不是重试 |
| 业务失败 | 余额不足 | 否 | 交给用户处理 |

## 小结

幂等与重试是同一个问题的两面：网络的不确定性逼着重试，重试逼迫幂等，幂等做到位后重试才敢放开。落地清单：写接口统一加幂等键（数据库唯一约束兜底）、消费者按代价选择去重手段（状态机优先）、重试一律指数退避加抖动、设重试预算、区分可重试与不可重试错误。最后保持一个清醒认知：exactly-once 只是 at-least-once 加幂等的效果，任何宣称绕过这条等价关系的“一次投递”都要打个问号。

## 参考资料

- Pat Helland · Idempotence Is Not a Medical Condition (ACM Queue, 2012)
- AWS 架构博客 · Exponential Backoff and Jitter
- Stripe 官方文档 · Idempotent Requests 与 API 错误处理
- 《数据密集型应用系统设计》· Martin Kleppmann，第 8 章 故障处理与幂等性
