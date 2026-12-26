---
title: InnoDB 缓冲池与刷脏
slug: innodb-buffer-pool
date: 2026-10-24
description: InnoDB 缓冲池如何组织数据页、LRU 链为何要分成冷热两段、脏页在什么时机被刷盘，以及几个关键参数该怎么调。
category: 数据库
tags: [InnoDB, 缓冲池, MySQL]
seeAlso: [page-cache-and-writeback, innodb-index-page-internals, mysql-redo-undo-binlog, mysql-locks]
aliases: [Buffer Pool, 缓冲池]
---

同一条查询，服务刚启动时第一次执行要几秒，再跑一次只要几毫秒，差别就在内存里那片缓存数据页的区域。InnoDB 让写操作先落在内存并标记为脏，再异步批量落盘，性能的根本来源就在这里。由此引出三个问题：页如何定位、空间不足时牺牲哪些页、脏页在什么时机被写回磁盘——LRU 链为什么要分冷热两段、几个关键参数该怎么调，答案都从这三问里推出来。

## 缓冲池是什么

InnoDB 读写数据的最小单位是页（默认 16KB），而磁盘随机 IO 的代价是内存访问的几万倍。缓冲池（buffer pool）就是内存里的一片区域，用来缓存这些页：读页时先查缓冲池，命中直接返回，未命中才从磁盘读入；写操作只改缓冲池里的页，把页标记为脏，稍后统一刷盘。

这个设计把「每次写都落盘」变成了「写内存 + 异步批量落盘」，是 InnoDB 性能的根本来源。理解缓冲池，本质上是理解三个问题：**页怎么找、淘汰谁、脏页什么时候刷**。

```sql
-- 查看缓冲池配置与运行状态（MySQL 8.0）
SHOW VARIABLES LIKE 'innodb_buffer_pool_size';
SHOW VARIABLES LIKE 'innodb_buffer_pool_instances';

SELECT POOL_ID, POOL_SIZE, FREE_BUFFERS, DATABASE_PAGES,
       MODIFIED_DATABASE_PAGES, HIT_RATE
FROM information_schema.INNODB_BUFFER_POOL_STATS;
```

`MODIFIED_DATABASE_PAGES` 就是当前脏页数，`HIT_RATE` 是命中率（MySQL 8.0 才有这个视图，8.0.14 之后字段较稳定）。命中率长期低于 99% 通常说明缓冲池偏小，或者有全表扫描在反复冲刷缓存。

## 页的组织与哈希查找

缓冲池内部并不是一个巨大的数组，而是由三部分组成：

| 结构 | 作用 | 大小关系 |
|---|---|---|
| page 数组 | 真正存放数据页的内存块 | `innodb_buffer_pool_size` 的主体 |
| hash 表 | 按「表空间号 + 页号」定位页 | 约为页数的 1/16 |
| 链表 | LRU 链、Flush 链、Free 链等 | 指针开销，几十字节每页 |

定位一页时，用 `(space_id, page_no)` 作为 key 查 hash 表，O(1) 找到内存块；找不到就触发一次读页。多实例配置下，每个 instance 有独立的数组、hash 表和链表，用来减少争用：`innodb_buffer_pool_instances` 在 8.0 默认是 8（要求总大小不小于 1GB），大内存机器上设成 8 到 16 通常比单实例更好，因为读写线程不用抢同一把链表的锁。

> 页的 hash 查找本身要加 latch（页级锁）。高并发下「缓冲池命中率很高但 CPU 打满」，往往不是 IO 问题，而是 latch 争用：大量线程在同一个页的 hash bucket 上排队。

## LRU 链：为什么不是普通 LRU

如果直接用标准 LRU，一次全表扫描会把所有热页挤出去，缓存瞬间失效。InnoDB 的对策是把 LRU 链切成两段：

- **young 区（热区）**：链头，新读入的页和频繁访问的页；
- **old 区（冷区）**：链尾，默认占总长度的 37.5%，由 `innodb_old_blocks_pct` 控制。

新页一律插入到 old 区的头部，而不是链头。只有当一个页在 old 区停留超过 `innodb_old_blocks_time`（默认 1000 毫秒）之后被再次访问，才会被移到 young 区。这样全表扫描读进来的页会在 old 区自生自灭，不会污染热区——因为扫描过程中它很快就又被下一次读顶出去了。

当一个页被访问并晋升到 young 区时，如果它已经接近链头，InnoDB 不会真的移动它，避免并发修改链表的开销。这个优化叫「延迟移动」，判断阈值是链头前 1/4 的位置。

> 调大 `innodb_old_blocks_pct` 让冷区更大，可以提升「大表扫描不冲掉热数据」的效果，但代价是热区变小、真正的高频页更容易被淘汰。默认的 37.5% 是经验值，除非有明确的扫描型业务，不建议改动。

## 脏页刷盘：四个时机

脏页必须刷盘，否则崩溃就丢数据。但刷盘是随机 IO，不能太频繁。InnoDB 在四个时机刷脏：

1. **后台线程周期性刷**：`innodb_page_cleaners`（默认 4）从 Flush 链上取页刷盘，目标是维持一个「安全水位」。
2. **redo 空间不足**：`write pos` 逼近 `checkpoint` 时强制刷脏，推进 checkpoint。这是最危险的，会阻塞写入。
3. **缓冲池不足**：需要读新页但没有空闲页时，从 LRU 尾部淘汰脏页（必须先刷盘才能复用内存）。
4. **正常关闭**：`innodb_fast_shutdown=0` 时会把所有脏页刷干净。

刷脏的控制参数主要是这两个：

| 参数 | 默认值 | 作用 |
|---|---|---|
| `innodb_io_capacity` | 200 | 后台刷脏的 IO 上限（IOPS） |
| `innodb_max_dirty_pages_pct` | 90 | 脏页比例超过该值就加速刷脏 |
| `innodb_max_dirty_pages_pct_lwm` | 10 | 脏页比例低于该值就放慢刷脏 |

在 NVMe 上把 `innodb_io_capacity` 留在 200 会明显浪费 IO 能力，通常建议调到磁盘真实 IOPS 的 50% 到 80%（比如 NVMe 设 2000 到 4000）。注意这个参数只影响**后台**刷脏速度，不影响前台写入的 redo 写入。

## 常见坑

- **缓冲池不是越大越好**。设成物理内存的 70% 到 80% 是常见经验，但不要超过「物理内存减去系统与其他进程开销」的安全线，否则会触发 swap，性能断崖式下跌。云上小内存实例尤其要注意。
- **`innodb_buffer_pool_chunk_size` 导致大小被取整**。缓冲池大小必须是 chunk 大小 × 实例数的整数倍，否则会被自动调整到最近的合法值，`SHOW VARIABLES` 看到的和你设的可能不一样。
- **在线调整大小是分批做的**，会短暂阻塞用户请求，建议在低峰期操作。
- **全表扫描的危害是真实的**。除了污染缓存，它还会让缓冲池的 hash 表和链表都变得繁忙。分析型查询建议放到只读副本上。
- **`SHOW ENGINE INNODB STATUS` 的 `BUFFER POOL AND MEMORY` 段**里有 `pages modified`、`pending writes: LRU` 等字段，是判断刷脏压力的第一手资料。`pending writes: LRU` 持续非零说明缓冲池不够、正在被淘汰逼迫刷脏。

## 预热与冷启动

实例重启后缓冲池是空的，所有查询都要重新读盘，这段时间的响应会明显变差，通常要几分钟到几十分钟才能回到稳态。MySQL 5.6 起支持**缓冲池预热**：正常关闭时把 LRU 链上每个页的表空间号与页号导出到一个文件，启动时再按顺序读回来。

```sql
-- 正常关闭时自动导出缓冲池的 40%（8.0 默认值）
SHOW VARIABLES LIKE 'innodb_buffer_pool_dump_at_shutdown';
SHOW VARIABLES LIKE 'innodb_buffer_pool_dump_pct';
SHOW VARIABLES LIKE 'innodb_buffer_pool_load_at_startup';

-- 不重启也可以手工导出/加载
SET GLOBAL innodb_buffer_pool_dump_now = ON;
SET GLOBAL innodb_buffer_pool_load_now = ON;
```

预热文件的加载是**后台异步**的，可以用 `information_schema.INNODB_BUFFER_POOL_STATS` 里的 `LOAD_STATUS` 观察进度（8.0 中该视图有 `POOL_SIZE` 等字段）。实践上建议把 `dump_pct` 设为 100，只在低峰做重启；如果是主从切换，最好提前在主库上手工 `dump_now` 再启动从库，让新实例一开始就有热数据。

预热不是万能的：它只能恢复「上次关闭时在 LRU 链上」的页，期间被修改过的页会因为 LSN 不匹配而需要重新校验。另外，云数据库通常由厂商接管这个流程，自己动手前先确认是否被平台覆盖。

## 与 redo 的联动

刷脏不只是「为了腾内存」。缓冲池里的脏页如果一直不刷，redo 就得一直保留对应日志，直到 `write pos` 追上 `checkpoint` 就无法再写。所以后台刷脏线程的进度直接决定了 redo 能否被安全覆盖。

这个联动关系解释了一个经典现象：**实例 TPS 周期性下跌**。原因往往是 redo 空间被写满、`write pos` 逼近 `checkpoint`，InnoDB 被迫同步刷一批脏页，写入请求在此期间被阻塞，等 checkpoint 推进后又恢复正常。表现就是「每隔几十秒卡一下」。

排查这个现象要看两个指标：`SHOW ENGINE INNODB STATUS` 里 `LOG` 段的 `Log sequence number` 与 `Last checkpoint at` 之间的差值（这就是需要保留的 redo 量），以及 `BUFFER POOL AND MEMORY` 段里的 `pages flushed up to`。如果这个差值长期贴着 redo 容量，说明刷脏速度跟不上写入速度，处理手段有三条：加大 redo 容量、提高 `innodb_io_capacity` 让后台刷得更快、或者降低写入峰值。注意前两条要配合：只加大 redo 而不提高刷脏能力，只是把抖动周期拉长。

## 参考资料

- MySQL 8.0 Reference Manual：The InnoDB Buffer Pool
- MySQL 8.0 Reference Manual：Configuring InnoDB Buffer Pool Size
- 《MySQL 技术内幕：InnoDB 存储引擎》（第 2 版），第 2 章 存储引擎 / 第 3 章 存储引擎
