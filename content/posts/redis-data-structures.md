---
title: Redis 数据结构与底层编码
slug: redis-data-structures
date: 2026-12-02
description: 五种基本类型背后用了哪些底层结构？为什么小数据量时用 listpack，大了要转跳表，以及编码转换的阈值。
category: 数据库
tags: [Redis, 缓存, 数据结构]
seeAlso: [redis-persistence, redis-cluster-slots, lru-and-lfu, cache-problems]
---

同一个 Hash，数据少时是紧凑的 listpack，多了就转成 hashtable；一个短字符串一旦被 APPEND，编码就从 embstr 变成 raw 且回不去了。对外五种类型，内部却是一整套按阈值切换的编码方案。这篇把五种类型各自的编码选择与转换阈值逐一说清，从 String 的三种编码到 ZSet 的跳表，解释为什么不是一律用哈希表就行，也给出内存优化与大 key 判定上的实践建议。

## 两条线：对外类型与底层编码

Redis 对外只暴露五种基本类型：String、List、Hash、Set、ZSet。但实现上分为两层：

- **对外类型**：用户 `SET`、`LPUSH` 时看到的类型；
- **底层编码**：`OBJECT ENCODING key` 返回的东西，决定了内存占用和操作复杂度。

同一个 Hash 类型，数据少时用 `listpack`（紧凑数组，省内存），数据多时用 `hashtable`（O(1) 但每个键值都要额外的指针开销）。这种「小用紧凑、大用高效」的双编码设计，是 Redis 在内存和性能之间做的核心权衡。

```bash
redis-cli SET user:1:name "凌"
redis-cli OBJECT ENCODING user:1:name
# "embstr"

redis-cli RPUSH list 1 2 3
redis-cli OBJECT ENCODING list
# "listpack"
```

## String：三种编码

| 编码 | 触发条件 | 说明 |
|---|---|---|
| `int` | 值是整数且能放进 `long` | 直接存数值，省空间 |
| `embstr` | 字符串长度 ≤ 44 字节 | 对象头和 SDS 一次分配，只读 |
| `raw` | 字符串长度 > 44 字节 | 对象头和 SDS 分开分配 |

`44` 这个数字来自 `redisObject`（16 字节）+ `sdshdr8`（3 字节）+ 字符串内容 + `\0`，正好卡在 64 字节的 jemalloc 分配档位内，多一个字节就要跳到 80 字节档。

```bash
redis-cli SET n 12345
redis-cli OBJECT ENCODING n      # "int"
redis-cli APPEND n "x"
redis-cli OBJECT ENCODING n      # "raw"，一旦 append 就变成 raw
```

**坑**：`embstr` 是只读的，任何修改（比如 `APPEND`、`SETRANGE`）都会把它转成 `raw` 再改，转换不可逆。所以「先 `SET` 短字符串，再频繁 `APPEND`」在性能上不如预期。

## List：listpack 与 quicklist

Redis 3.2 之前用 `ziplist` + `linkedlist`，之后统一成 **quicklist**——一个由多个 `listpack` 节点组成的双向链表。单个 listpack 太大就拆，兼顾连续内存的局部性和链表的可伸缩性。

```bash
redis-cli CONFIG GET list-max-listpack-size
# 1) "list-max-listpack-size"
# 2) "128"     # 每个节点最多 128 个元素，-2 表示按 8KB 大小限制
```

Redis 7.0 起 `list-max-ziplist-size` 改名 `list-max-listpack-size`，因为 ziplist 被 listpack 取代了。**用旧配置项名字在老版本上有效、新版本上不生效**，迁移时要检查。

## Hash：listpack 与 hashtable

```bash
redis-cli CONFIG GET hash-max-listpack-entries   # 默认 128
redis-cli CONFIG GET hash-max-listpack-value     # 默认 64
```

两个条件都满足才用 `listpack`，任一超过就转成 `hashtable`。转换**单向不可逆**：转成 `hashtable` 后即使删掉元素，也不会变回 `listpack`。

这个特性经常被用来解释「为什么我删了数据，内存没降」——编码没变，`hashtable` 的桶数组还在。

```bash
# 观察转换
redis-cli HSET h f1 v1
redis-cli OBJECT ENCODING h        # "listpack"
redis-cli HSET h f2 $(python -c "print('x'*100)")
redis-cli OBJECT ENCODING h        # "hashtable"
redis-cli HDEL h f2
redis-cli OBJECT ENCODING h        # 还是 "hashtable"
```

## Set：intset、listpack、hashtable

- **intset**：元素全是整数时使用，内部是有序数组，查找用二分，O(log n)；
- **listpack**：Redis 7.2 引入，元素较少且都不是整数时使用；
- **hashtable**：默认，O(1)。

```bash
redis-cli CONFIG GET set-max-intset-entries     # 默认 512
redis-cli CONFIG GET set-max-listpack-entries   # 默认 128（7.2+）
```

intset 有升级机制：本来只存 `int16`，插入一个大数会自动升级到 `int32`/`int64`，**升级后不可降级**。

## ZSet：listpack 与 skiplist

ZSet 是唯一一个「跳表 + 哈希表」双结构的类型：

| 编码 | 条件 | 结构 |
|---|---|---|
| `listpack` | 元素数 ≤ 128 且每个成员 ≤ 64 字节 | 按 score 有序排列的紧凑数组 |
| `skiplist` | 否则 | 跳表（按 score 排序）+ hashtable（member→score 映射） |

为什么用跳表而不是红黑树：

- 跳表**实现简单**，插入删除只需改几处指针，红黑树要处理旋转；
- 跳表**范围查询天然友好**，第 0 层就是有序链表，`ZRANGE` 直接顺着走；
- 跳表**并发更容易做**（虽然 Redis 单线程用不到）；
- 内存上通过调节节点层数（`ZSKIPLIST_P = 0.25`）可以做到和红黑树接近。

跳表的层数计算：`level = 1` 开始，每次有 1/4 概率加一层，期望层数约 1.33，平均查找复杂度 O(log n)。

## 编码转换速查

| 类型 | 小数据编码 | 大数据编码 | 关键阈值 |
|---|---|---|---|
| String | `int` / `embstr` | `raw` | 44 字节 |
| List | `quicklist`（节点内是 listpack） | 同上 | `list-max-listpack-size` |
| Hash | `listpack` | `hashtable` | 128 个字段 / 64 字节 |
| Set | `intset` | `hashtable` | 512 个整数 |
| ZSet | `listpack` | `skiplist` | 128 个成员 / 64 字节 |

## 内存优化实践

**1. 控制单个 key 的元素数量。** 一个大 Hash 存十万字段，用 `HGETALL` 会阻塞主线程（Redis 单线程模型）。用 `HSCAN` 分批遍历：

```bash
redis-cli HSCAN big_hash 0 COUNT 100
```

**2. 用 `OBJECT ENCODING` 验证优化效果。** 如果本意是让 Hash 走 `listpack` 省内存，结果发现是 `hashtable`，说明阈值超了，需要拆 key。

**3. 注意 `MEMORY USAGE`。** 单个 key 的真实内存占用比「数据长度」大得多，尤其是 `hashtable` 编码，桶数组的开销可能远超内容本身。

```bash
redis-cli MEMORY USAGE big_hash
redis-cli --bigkeys            # 扫描大 key，生产环境建议在从库执行
```

**4. 不要指望删除能缩小内存。** 编码不可逆 + 内存碎片，两者叠加导致「删了数据但 `INFO memory` 的 `used_memory` 不降」。可以用 `MEMORY PURGE` 主动整理（依赖 jemalloc）或开启 `activedefrag`。

## 跳表的实现细节

ZSet 用跳表而不是红黑树，值得展开看几行源码级的细节。跳表节点是这样的：

```c
typedef struct zskiplistNode {
    sds ele;                          // 成员（SDS 字符串）
    double score;                     // 分值
    struct zskiplistNode *backward;   // 后退指针（只有第 0 层有）
    struct zskiplistLevel {
        struct zskiplistNode *forward;
        unsigned long span;           // 跨度：用于 O(log n) 算排名
    } level[];
} zskiplistNode;
```

两个字段值得注意：

- **`backward` 只在第 0 层有**。跳表的正向查找用 `forward`，但 `ZREVRANGE` 需要反向遍历，所以加了这个指针，空间开销只多一个指针。
- **`span`（跨度）**。每个 `forward` 指针都记录「跨越了多少个节点」，这样 `ZRANK`（查排名）不用真的遍历，把沿途 span 累加即可，复杂度 O(log n)。没有 span 的话 `ZRANK` 就得 O(n)。

`ZRANGE` 的时间复杂度是 O(log n + M)，其中 M 是返回的元素个数：先 O(log n) 定位起点，再顺着第 0 层链表走 M 步。`ZRANK` 是 O(log n)，`ZSCORE` 是 O(1)（因为同时维护了 hashtable）。

**为什么 ZSet 要同时维护 hashtable 和跳表？** 因为两种查询需求：按成员查分值（`ZSCORE`）用 hashtable O(1)；按分值范围查成员（`ZRANGEBYSCORE`）用跳表 O(log n)。只留一个结构，另一种操作就退化了。代价是同一份数据存两遍，内存翻倍。

## 各类型的「大 key」判定

排查大 key 时按类型有不同标准，经验值如下：

| 类型 | 元素数阈值 | 字节数阈值 |
|---|---|---|
| String | — | 10 KB |
| List | 5000 | 1 MB |
| Hash | 5000 | 1 MB |
| Set | 5000 | 1 MB |
| ZSet | 5000 | 1 MB |

超过阈值的大 key 有几个风险：

- **删除会阻塞**。`DEL big_hash` 要释放所有节点，可能耗时几十毫秒。Redis 4.0 引入 `UNLINK`（异步删除），把释放内存的操作交给后台线程。生产上删大 key 一律用 `UNLINK`。
- **集群模式下数据倾斜**。整个 key 落在某一个槽，如果这个槽的实例内存被打满，会触发内存淘汰甚至 OOM。
- **`HGETALL`/`SMEMBERS` 一次返回全部**，网络和序列化都会爆。改用 `HSCAN`/`SSCAN`/`ZSCAN`。

```bash
redis-cli UNLINK big_hash              # 异步删除
redis-cli --bigkeys                    # 扫描所有 key 找大 key（生产慎用，建议在从库执行）
redis-cli --hotkeys                    # 需要开启 maxmemory-policy 为 LFU 才有效
```

## 一个小结：为什么不是「都用 hashtable 就行」

如果所有类型都用 `hashtable`，实现最简单、操作都是 O(1)，但内存会炸。Redis 的设计哲学是「**在数据量小的时候，用紧凑的数组结构省内存；数据量大到一定程度，再换成真正的高效结构**」。代价是每个 key 都要检查编码阈值，以及编码转换的一次性开销。

理解这一点之后，很多运维现象就能解释通了：

- 为什么「小 key 比大 key 省内存」——`listpack` 没有指针开销；
- 为什么「改一下编码阈值，内存能省一半」——`hash-max-listpack-entries` 从 128 调到 512，更多 Hash 走紧凑编码；
- 为什么「删了数据内存不降」——编码不可逆 + 碎片。

## 参考资料

- Redis 官方文档：Data types
- Redis 官方文档：Memory optimization
- Redis 源码：`src/object.c`、`src/t_zset.c`、`src/listpack.c`
- 《Redis 设计与实现》第 8 章 · 对象
