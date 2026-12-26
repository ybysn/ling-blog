---
title: 缓存穿透、击穿与雪崩：区别与应对
slug: cache-problems
date: 2026-12-19
description: 分清缓存穿透、击穿与雪崩：成因、现象与典型解法，附可复现的代码骨架与压测验证思路。
category: 系统设计
tags: [缓存, 高并发, 系统设计]
seeAlso: [bloom-filter-and-cache, redis-data-structures, lru-and-lfu, http-caching]
aliases: [缓存穿透, 缓存击穿, 缓存雪崩]
---

三个名字里都带着"缓存挂了"的意味，成因却各不相干：一种请求的压根是库里不存在的记录，一种是某个热点恰好到了过期的那一刻，还有一种是缓存层整片失灵。用错手段钱就白花了。这篇按这三类成因分别给出对应的处理套路，包括空值缓存、布隆过滤器、互斥重建、逻辑过期与过期时间打散，也讨论缓存与数据库如何保持一致，最后给出用 wrk 观察命中率与数据库流量的验证方法。

## 三者的区别，一句话记住

三个词都带"击穿"的意味，但成因完全不同，用错方案就是白花钱。

| 名称 | 成因 | 关键特征 | 请求量 | 数据库压力 |
|---|---|---|---|---|
| 缓存穿透 | 查的数据**根本不存在** | 缓存和库里都没有，每次都落库 | 攻击式、可任意构造 | 被无效查询打满 |
| 缓存击穿 | **单个热点 key** 过期的瞬间 | 并发请求同时打到同一行数据 | 突发、与某个 key 强相关 | 集中在同一条记录上 |
| 缓存雪崩 | **大量 key 同时失效**或缓存整体不可用 | 缓存层大面积失灵 | 全量 | 整个库被打垮 |

判断口径：**穿透是"没有数据"，击穿是"一个数据"，雪崩是"一片数据"**。

## 缓存穿透：查不存在的数据

攻击者构造一个不存在的 ID（比如负数、随机 UUID），由于缓存没有、数据库也没有，这条请求必然落到数据库。数据库查不到，通常也不会回写缓存，于是下次同样的请求继续落库。如果 QPS 拉高，数据库就被一堆"什么也没查到"的请求拖死。

### 解法一：缓存空值

查到数据库为空时，也写一个特殊值（如 `NULL` 或空字符串）进缓存，TTL 设短一些（30～120 秒）。

```java
public User getUser(long id) {
    String key = "user:" + id;
    String cached = redis.get(key);
    if (cached != null) {
        // 命中空值缓存，直接返回 null，不再落库
        return "NULL".equals(cached) ? null : JSON.parseObject(cached, User.class);
    }
    User user = userDao.selectById(id);
    if (user == null) {
        redis.setex(key, 60, "NULL");   // 空值 TTL 必须短
        return null;
    }
    redis.setex(key, 3600, JSON.toJSONString(user));
    return user;
}
```

坑：如果攻击者每次都用不同的 ID，空值缓存会占用大量内存。需要配合内存淘汰策略，并对"空值 key 数量"做监控。

### 解法二：布隆过滤器

布隆过滤器（Bloom Filter）是一个位数组加多个哈希函数，特点是"说不存在就一定不存在，说存在可能误判"。把全量合法 ID 预先加载进去，请求进来先过一遍，被判定不存在就直接返回。

代价是：标准布隆过滤器不支持删除（删除会破坏其他元素的位），误判率随元素数量上升。要删除可以用计数布隆过滤器或布谷鸟过滤器。

### 解法三：入口校验

最便宜的一层。ID 是自增数字，就校验必须是正整数且不大于某个上界；是 UUID，就校验长度和字符集。大量无效流量在网关层就被挡掉了。

### 解法四：限流与熔断

穿透型流量往往伴随明显的异常特征：同一个 IP 的 QPS 突然抬高、请求的 ID 分布极不均匀、缓存命中率跌破基线。这时在网关层按 IP 或按用户维度限流，比在业务层逐个兜底更有效。指标采集要提前做，等数据库被打满再想限流就已经来不及了。

## 缓存击穿：热点 key 过期的瞬间

假设某个商品的详情缓存 TTL 是 1 小时，到期那一秒，5000 个并发请求同时发现缓存空了，一起回源查数据库。这就是击穿——压力不在总量，而在**同一时刻的集中度**。

### 解法一：互斥重建

只允许一个请求去回源，其余请求等待或短暂返回旧值。

```java
public String getWithMutex(String key) {
    String value = redis.get(key);
    if (value != null) return value;

    String lockKey = "lock:" + key;
    // SET lockKey 1 NX PX 10000，防止并发重建
    Boolean locked = redis.opsForValue()
        .setIfAbsent(lockKey, "1", Duration.ofSeconds(10));
    if (Boolean.TRUE.equals(locked)) {
        try {
            value = db.query(key);
            redis.setex(key, 3600, value);
            return value;
        } finally {
            redis.delete(lockKey);
        }
    }
    // 没抢到锁：短暂休眠后重试，或直接返回旧值
    sleep(50);
    return redis.get(key);
}
```

坑：这把锁的过期时间要大于回源耗时，否则第一个请求还没写完缓存锁就没了，出现第二批并发回源。

### 解法二：逻辑过期

缓存里存的不是裸数据，而是 `{data, expireAt}`，物理上不设 TTL 或设得很长。读到数据时判断 `expireAt` 是否已过：没过就直接返回；过了就尝试抢锁异步刷新，当前请求仍返回旧数据。这样任何请求都不会阻塞，代价是可能返回短暂陈旧的数据。

### 解法三：热点 key 不过期

对已知的热点（首页、秒杀商品），干脆不设 TTL，由后台定时任务或数据变更事件主动刷新。

## 缓存雪崩：一片同时倒下

两种情形。一是大量 key 在相近时间过期——通常是因为服务启动时批量预热，所有 key 用了同一个 TTL，于是 1 小时后集体到期。二是 Redis 集群整体挂掉或网络分区，所有请求直接穿透到数据库。

### 解法

1. **TTL 加随机抖动**：在基础 TTL 上加 0～600 秒的随机值，把过期时间摊平。
   ```java
   int ttl = 3600 + ThreadLocalRandom.current().nextInt(600);
   redis.setex(key, ttl, value);
   ```
2. **多级缓存**：本地缓存（Caffeine / Guava）挡一层，Redis 挡一层，数据库最后。Redis 挂了本地缓存还能顶一阵。
3. **缓存高可用**：主从 + 哨兵或 Cluster 模式，避免单点。
4. **熔断与限流**：回源路径上加限流器，宁可拒绝一部分请求，也不要让数据库彻底崩掉。数据库一旦过载，恢复时间远长于拒绝请求的代价。
5. **持久化兜底**：Redis 开启 AOF/RDB，重启后能快速恢复数据，缩短雪崩窗口。

## 缓存与数据库的一致性

严格意义上"缓存和库强一致"做不到，只能做最终一致。常用手段：

- **先更新数据库，再删除缓存**（Cache Aside）。相比"先删缓存再更新库"，它把不一致窗口压得更小。
- **延迟双删**：更新库后删一次缓存，隔几百毫秒再删一次，防止"读请求在更新期间把旧值写回缓存"。
- **订阅 binlog**：用 Canal、Debezium 监听数据库变更，异步删缓存，把耦合从业务代码里摘出来。

坑：如果用了主从复制的数据库，从库延迟会导致"读请求读到旧值又写回缓存"。这种情况要么强制读主库，要么用 binlog 方案。

## 压测与验证

方案写完了要能验证。一个最小做法：用 `wrk` 或 `ab` 对接口打固定 QPS，同时观察两个指标——缓存命中率和数据库 QPS。

```bash
# 200 并发、持续 30 秒、每连接 10 个请求
wrk -t8 -c200 -d30s --latency "http://localhost:8080/api/user?id=1"
```

```bash
# 实时看 Redis 命中率
redis-cli info stats | grep -E 'keyspace_hits|keyspace_misses'
```

穿透场景下 `keyspace_misses` 会远高于 `keyspace_hits`；雪崩场景下数据库 QPS 曲线会垂直拉升。把这两个指标接进监控，比事后猜原因有用得多。

## 参考资料

- Redis 官方文档：Key eviction 与 Caching patterns
- 《Redis 设计与实现》· 黄健宏，第 8 章 数据库
- Martin Fowler · Cache-Aside Pattern
- Burton H. Bloom, Space/Time Trade-offs in Hash Coding with Allowable Errors (1970)
