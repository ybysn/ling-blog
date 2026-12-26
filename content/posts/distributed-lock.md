---
title: 分布式锁：Redis 与 ZooKeeper 的实现与陷阱
slug: distributed-lock
date: 2026-10-18
description: 分布式锁的五个条件，Redis 的 SET NX 加 Lua 解锁、ZooKeeper 临时顺序节点，以及锁过期等陷阱。
category: 系统设计
tags: [分布式锁, Redis, 系统设计]
seeAlso: [distributed-transactions-2pc, idempotency-and-retry, consensus-raft, snowflake-id-and-clock]
aliases: [分布式锁, Redlock]
---

单机锁只能管住同一个 JVM 里的线程，服务一拆两台机器，两把内存锁互不可见，库存就扣成了负数。跨进程的互斥得请一位各方都够得着的裁判来主持，而一把合格的分布式锁要同时守住互斥、不死锁、谁加锁谁解锁、可用性这几条，不同实现的差异几乎都体现在这些取舍上。这篇用 Redis 的 SET NX 加 Lua 解锁与 ZooKeeper 的临时顺序节点两条路线作对比，重点拆开锁过期、主从切换丢锁、锁粒度这些真会出事的陷阱。

## 本地锁为什么不够

`ReentrantLock`、`synchronized` 只能锁住同一个 JVM 里的线程。服务部署两台机器，各自的内存锁互不可见，两个线程同时进入临界区，库存就扣成了负数。跨进程、跨机器的互斥需要一个所有参与者都能访问的外部协调者——这就是分布式锁。

## 一把合格的分布式锁要满足什么

1. **互斥**：任意时刻只有一个持有者。
2. **不死锁**：持有者宕机后，锁必须能自动释放。
3. **可重入**（可选）：同一线程可多次获取。
4. **谁加锁谁解锁**：不能出现 A 加的锁被 B 删掉。
5. **可用性**：锁服务本身不能是单点。

不同实现的差异，几乎都体现在这五条的取舍上。

## Redis 实现

核心是 `SET key value NX PX`：`NX` 表示 key 不存在才设置，`PX` 设置毫秒级过期时间，两个操作在 Redis 里是原子的。

```java
public class RedisLock {
    private final StringRedisTemplate redis;

    public boolean tryLock(String key, String token, long ttlMs) {
        // value 放一个随机 token，解锁时要校验
        Boolean ok = redis.opsForValue()
            .setIfAbsent(key, token, Duration.ofMillis(ttlMs));
        return Boolean.TRUE.equals(ok);
    }
}
```

**解锁必须用 Lua 保证"校验 + 删除"原子。** 如果分成两步：`GET` 到是自己的 token，然后在 `DEL` 之前锁恰好过期、被另一个线程获取，这时 `DEL` 删掉的是别人的锁。

```lua
-- unlock.lua
-- KEYS[1] = 锁的 key, ARGV[1] = 客户端自己的 token
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
else
    return 0
end
```

```java
private static final DefaultRedisScript<Long> UNLOCK =
    new DefaultRedisScript<>(unlockLua, Long.class);

public boolean unlock(String key, String token) {
    Long r = redis.execute(UNLOCK, Collections.singletonList(key), token);
    return r != null && r == 1L;
}
```

## 重入与阻塞等待

`SET NX` 的语义是"不存在才能加锁"，同一线程再次加锁会失败，所以上面的实现是不可重入的。要支持重入，需要把 value 换成 `{持有者标识, 重入次数}`，用 Lua 脚本在加锁时判断"是不是我"：是我的就把次数加一，不是就返回失败。Redisson 的 Hash 结构正是这个思路，配合线程 ID 做持有者标识。

同样，`tryLock` 失败后是立刻返回还是等待，也取决于业务。防重复提交只需要"抢不到就拒"，而"同一订单串行处理"则需要排队等待。Redisson 的 `tryLock(waitTime, leaseTime, unit)` 提供了带等待时间的版本，但要注意：等待时间过长会把线程池拖满，反而放大故障，一般设一个远小于接口超时的值。

## 陷阱一：锁过期了业务还没跑完

TTL 设了 10 秒，但业务因为 GC 停顿或下游慢查询跑了 15 秒。第 10 秒锁自动释放，第二个线程拿到锁进入临界区，此时两个线程在同时改同一份数据——互斥被打破。

解法是**看门狗（watchdog）**：持锁期间起一个后台线程，每隔 TTL/3 检查一次，如果业务还在跑就续期。Redisson 的 `RLock` 默认就是这么做的，默认锁 30 秒、每 10 秒续一次。它的续期逻辑只在自己仍持有锁（token 匹配）时才生效，所以不会误续别人的锁。

```java
RLock lock = redisson.getLock("order:" + orderId);
lock.lock(30, TimeUnit.SECONDS);   // 注意：显式传 leaseTime 会关闭看门狗
try {
    doBusiness();
} finally {
    lock.unlock();
}
```

坑：`lock(30, TimeUnit.SECONDS)` 这种显式指定租期的写法会让 Redisson **不启用看门狗**，锁到期就释放，不管业务跑没跑完。要用看门狗就别传 leaseTime，用无参的 `lock()`。

## 陷阱二：主从切换丢锁

Redis 主从是异步复制的。客户端 A 在 master 上拿到锁，master 在把这条命令复制给 slave 之前宕机，slave 被提升为新 master，此时锁信息已经不存在，客户端 B 也能拿到锁——两个客户端同时持有同一把锁。

这个问题在纯主从模式下无解。缓解手段有两个：

- **Redlock**：向 N 个（通常 5 个）互相独立的 Redis 节点依次加锁，超过半数成功且总耗时小于锁有效期才算成功。它降低了单点故障的影响，但仍有争议——Martin Kleppmann 指出时钟跳变、GC 停顿、网络延迟都可能让 Redlock 失效，除非再引入 fencing token。
- **fencing token**：锁服务每次授予锁时返回一个单调递增的序号，客户端带着它去访问资源，资源端拒绝序号比已见过的更小的请求。这从根本上解决了"旧锁持有者迟到写入"的问题，但它要求资源端配合，不只是加锁一方的事。

## 锁粒度与锁的边界

锁的粒度直接决定并发度。锁整个表、锁整个用户、锁单个订单，吞吐差好几个数量级。判断标准是：**锁的范围只需要覆盖"被并发修改的那份数据"**，多一分都是浪费。同时要留意锁和事务的顺序——把加锁放在事务外还是事务内，会直接影响锁的持有时间；放在 `@Transactional` 内部意味着锁要等到事务提交才释放，持有时间被事务拉长，竞争会更激烈。

## ZooKeeper 实现

ZooKeeper 的做法完全不同：在锁节点下创建**临时顺序节点**（ephemeral sequential），序号最小的那个持有锁，其余节点监听前一个节点。

```text
/locks/order-1001
├── lock-0000000001   ← 序号最小，持有锁
├── lock-0000000002   ← 监听 0001
└── lock-0000000003   ← 监听 0002
```

要点：

- **临时节点**：客户端与 ZK 的会话断开（进程崩溃、网络分区），节点自动删除，锁自动释放。不需要 TTL，也不存在"业务跑太久锁先过期"的问题。
- **顺序节点**：天然排队，公平，且不会出现"惊群"——每个等待者只监听前一个节点，而不是所有人一起抢。
- **ZAB 协议**：写入需要过半节点确认，主从切换时不会丢锁，一致性比 Redis 主从强。

```bash
# 用 zkCli 看一眼锁节点的结构
zkCli.sh -server 127.0.0.1:2181
[zk: localhost:2181] ls /locks/order-1001
[lock-0000000001, lock-0000000002]
[zk: localhost:2181] get /locks/order-1001/lock-0000000001
```

## 两种实现怎么选

| 维度 | Redis | ZooKeeper |
|---|---|---|
| 性能 | 高（单次 SET 操作，十万级 QPS） | 中（写需过半确认，万级） |
| 一致性 | 主从异步复制，切换可能丢锁 | ZAB 协议，强一致 |
| 锁释放 | 依赖 TTL 或看门狗 | 会话断开自动删除临时节点 |
| 公平性 | 不保证 | 顺序节点，天然公平 |
| 运维成本 | 低 | 需要额外维护 ZK 集群 |
| 适合场景 | 高并发、能容忍极小概率重复 | 强一致要求、并发量不极端 |

经验判断：**并发量高、对偶发重复不敏感（比如防重复提交、缓存重建），用 Redis；对互斥有硬性要求（比如财务、账务、库存扣减），用 ZooKeeper，或者 Redis + fencing token + 数据库唯一约束兜底。**

最后一道保险是**业务层幂等**。锁失效的概率很低但确实存在，数据库的唯一约束、状态机的合法性检查这类兜底，比"相信锁一定没问题"要可靠得多。分布式锁是性能优化，不是正确性保证。

## 参考资料

- Redis 官方文档：SET 命令（NX/PX）与 EVAL
- Redisson 官方文档：RLock 与 Watchdog 机制
- Apache ZooKeeper 官方文档：ZooKeeper Recipes and Solutions（Locks）
- Martin Kleppmann · How to do distributed locking
