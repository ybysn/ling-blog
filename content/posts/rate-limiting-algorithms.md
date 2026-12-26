---
title: 限流算法：计数器、滑动窗口、漏桶与令牌桶
slug: rate-limiting-algorithms
date: 2026-12-03
description: 四种限流算法的原理与边界：固定窗口的临界突刺、滑动窗口的精度、漏桶与令牌桶的取舍，附实现。
category: 系统设计
tags: [限流, 高并发, 系统设计]
---

限流设成每秒一百次，第一个窗口末尾十毫秒放进来一百个请求，下一个窗口开头十毫秒又进来一百个，两格单独看都没超，夹在中间的那二十毫秒里却压了两百个。临界突刺就是这么来的。这篇把计数器、滑动窗口、漏桶、令牌桶四种算法的形态与边界摆在一起比较，说明各自适合什么流量特征，再谈分布式下的一致性与突发、排队这些容易忽略的细节。

## 限流要解决的问题

系统的处理能力有上限。当请求量超过上限，如果不做任何控制，延迟会上升、线程池会被占满、上游超时重试又进一步加压，最终整条链路崩溃。限流的作用是**主动丢弃或延迟一部分请求，保住剩余请求的服务质量**。

判断限流做得好不好，看两个指标：一是被拒绝的比例是否可控（不能把正常用户也拦了），二是通过的那部分请求延迟是否稳定。

## 四种算法的定位

| 算法 | 输出形态 | 能否应对突发 | 实现复杂度 | 典型实现 |
|---|---|---|---|---|
| 固定窗口计数器 | 窗口内放行 N 个 | 差（边界可翻倍） | 最低 | 内存计数 / Redis INCR |
| 滑动窗口 | 任意时间窗内放行 N 个 | 中 | 中 | Redis ZSET / 分段计数 |
| 漏桶 | 恒定速率流出 | 不允许突发 | 低 | 队列 + 定时消费 |
| 令牌桶 | 平均速率 + 有限突发 | 允许（桶容量） | 低 | Guava RateLimiter |

## 固定窗口计数器

最简单的实现：给每个维度（用户、IP、接口）记一个计数器，第一个请求进来时设 TTL 为一秒，之后每来一个请求 `INCR`，超过阈值就拒绝。

```java
// Redis 实现的固定窗口：key 带秒级时间戳，天然分窗
String key = "rate:" + userId + ":" + (System.currentTimeMillis() / 1000);
Long count = redis.incr(key);
if (count == 1) {
    redis.expire(key, 2);          // 多留 1 秒余量，防止 key 在窗口内提前过期
}
if (count > 100) {
    throw new RateLimitException("too many requests");
}
```

问题出在窗口边界。假设限流是 100 次/秒：第 1 秒的最后 10 毫秒里放了 100 个请求，第 2 秒的前 10 毫秒又放了 100 个请求。单看每个窗口都是 100，但跨窗口的 20 毫秒里实际通过了 200 个——**瞬时压力翻倍**。这个现象叫临界突刺。

## 滑动窗口

思路是让统计窗口跟着时间一起滑动，而不是按整秒硬切。两种实现：

**方案 A：精确滑动，用 ZSET 记录每次请求的时间戳。**

```java
public boolean allow(String key, int limit, int windowMs) {
    long now = System.currentTimeMillis();
    String zset = "sw:" + key;
    redis.zremrangeByScore(zset, 0, now - windowMs);  // 清掉窗口外的
    Long count = redis.zcard(zset);
    if (count >= limit) return false;
    redis.zadd(zset, now, now + ":" + UUID.randomUUID());
    redis.expire(zset, windowMs / 1000 + 1);
    return true;
}
```

精度最高，但每次请求要一次 ZSET 操作，内存与 CPU 都随 QPS 线性增长。只适合低 QPS、对精度要求高的场景。

**方案 B：分段近似。** 把 1 秒切成 10 个 100 毫秒的小格子，每个格子独立计数，统计当前格子加上前面 9 个格子的总和。格子越多越平滑，代价是内存。这就是所谓的"滑动窗口日志"与"滑动窗口计数"的折中。

## 漏桶：匀速流出

漏桶的模型是一个底部有孔的水桶：请求往桶里倒水，桶以恒定速率往下漏。桶满了就拒绝新请求。关键特性是**流出速率恒定**——不管进来多少，出去的一定是匀速的，因此它天然具备整流作用，适合对接下游有硬性速率要求的场景（比如调第三方接口，对方明确说"最多 10 QPS"）。

```java
public class LeakyBucket {
    private final int capacity;          // 桶容量
    private final double leakPerMs;      // 每毫秒漏多少
    private double water = 0;
    private long lastLeak = System.currentTimeMillis();

    public LeakyBucket(int capacity, int leakPerSecond) {
        this.capacity = capacity;
        this.leakPerMs = leakPerSecond / 1000.0;
    }

    public synchronized boolean tryAcquire() {
        long now = System.currentTimeMillis();
        water = Math.max(0, water - (now - lastLeak) * leakPerMs);
        lastLeak = now;
        if (water + 1 > capacity) return false;
        water += 1;
        return true;
    }
}
```

坑：漏桶不允许突发。哪怕桶是空的，一个请求进来也必须等它慢慢漏，对用户体验不友好。这也是后来令牌桶更常用的原因。

## 令牌桶：允许有限突发

令牌桶反过来：系统以恒定速率往桶里放令牌，桶有容量上限。请求进来时**必须先拿到一个令牌**，拿不到就拒绝或等待。因为桶里通常攒着一些令牌，所以短时间的突发可以立刻通过，长期平均速率仍然被限住。

```java
// Guava 的 RateLimiter 是令牌桶的经典实现
private static final RateLimiter limiter = RateLimiter.create(100.0); // 100 QPS

public void handle() {
    // 拿不到令牌就阻塞等待，适合"宁愿等也不拒绝"的场景
    limiter.acquire();
    // 或者用 tryAcquire 直接丢弃
    if (!limiter.tryAcquire(200, TimeUnit.MILLISECONDS)) {
        throw new RateLimitException("busy");
    }
    doBusiness();
}
```

`RateLimiter.create(100, 1, TimeUnit.SECONDS)` 里的 warmup 参数值得一提：它让桶里的令牌数在预热期内逐步增加，避免刚启动时被瞬间打满。对大流量服务，冷启动直接放开全速很容易把后端打挂。

## 选型的一点经验

单机、追求极致简单，用固定窗口就够，把窗口缩小到 100 毫秒能缓解临界突刺；需要对外承诺"任意 N 秒内不超过 M 次"，才值得上精确滑动窗口。面对下游有硬性速率约束，用漏桶；面向用户、需要容忍正常突发，用令牌桶。多数业务系统最终的组合是：网关层令牌桶做粗粒度保护，服务内部按资源做信号量或并发数限制。

## 分布式限流

单机限流用内存即可，但服务部署了 20 个实例，每个实例各限 100 QPS，实际总入口就是 2000 QPS，很可能超过预期。这时需要分布式限流：

1. **Redis + Lua**：把"取令牌"逻辑写成 Lua 脚本，保证原子性。一次 RTT 换一次判定，成本可接受，但要接受 Redis 成为新的性能瓶颈。
2. **令牌预取**：每个实例一次从 Redis 申请一批令牌（比如 10 个）缓存在本地，用完再申请。减少 Redis 调用次数，代价是精度变粗——某实例预取了但没用的令牌，别人用不到。
3. **网关统一限流**：在入口层（Nginx、Spring Cloud Gateway、Envoy）集中限流，后端服务不感知。适合按租户、按 API 计费的场景。

Nginx 的 `limit_req` 就是漏桶模型：`rate` 定义漏速，`burst` 定义桶容量，`nodelay` 决定突发请求是排队等待还是立刻处理。

```nginx
limit_req_zone $binary_remote_addr zone=perip:10m rate=10r/s;

server {
    location /api/ {
        limit_req zone=perip burst=20 nodelay;
        limit_req_status 429;
        proxy_pass http://backend;
    }
}
```

## 几个容易被忽略的细节

- **限流要有反馈**：返回 429 时带上 `Retry-After` 头，告诉客户端多久后重试，否则客户端只会立刻重试，等于没限。
- **按什么维度限**：按 IP 容易被共享出口误伤；按用户 ID 需要先鉴权；按接口加全局维度通常最稳妥。多维度叠加时要注意规则之间是取最严还是分别计数。
- **不要只做限流不做降级**：限流之后剩下的请求如果仍然依赖慢资源，延迟照样会堆。配合超时、熔断、降级才是完整的保护。
- **区分"拒绝"和"排队"**：令牌桶的 `acquire` 是排队，漏桶是匀速放行，固定窗口是直接拒绝。业务上要明确哪种更合适——秒杀场景排队会让线程堆积，直接拒绝反而更好。

## 参考资料

- Guava 官方文档：RateLimiter
- Nginx 官方文档：ngx_http_limit_req_module
- Stripe Engineering Blog · Scaling your API with rate limiters
- 《数据密集型应用系统设计》· Martin Kleppmann，第 8 章 分布式系统的麻烦
