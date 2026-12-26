---
title: PostgreSQL MVCC 与 vacuum
slug: postgresql-mvcc-vacuum
date: 2026-10-23
description: PostgreSQL 用堆内多版本代替 undo，旧版本靠 vacuum 回收；讲清可见性判断、HOT 更新、表膨胀的成因与治理手段。
category: 数据库
tags: [PostgreSQL, MVCC, vacuum]
---

同样叫 MVCC，PostgreSQL 却把每一个版本都留在表里，于是「旧数据谁来清」成了一个必须回答的问题。这不是历史包袱，而是它那套设计与生俱来的配套。这篇从它与 InnoDB 截然相反的路径讲起，说明元组头的两个事务字段怎样决定可见性，HOT 更新需要满足什么条件、fillfactor 为何要留白，再谈表膨胀的成因、vacuum 的职责与事务 ID 回卷的风险。

## 与 InnoDB 的根本分歧

两种主流数据库都叫 MVCC，但实现路径相反：

- InnoDB 把最新版本留在表里，旧版本挪进 undo log，靠回滚指针串成链；
- PostgreSQL 把**所有版本都留在表里**（堆文件 heap），每行自带事务信息，旧版本要等 vacuum 来清理。

这个分歧带来一连串后果。InnoDB 的读要沿链回溯，链长了读变慢；PostgreSQL 的读直接看当前页，不需要回溯，但表会因为残留死元组而**膨胀**，且必须有一个 vacuum 过程来回收空间。所以「PostgreSQL 需要 vacuum」不是历史包袱，而是其 MVCC 设计的必然配套。

> PostgreSQL 的表文件里既有活元组也有死元组，`SELECT` 只返回活元组。这意味着 `pg_relation_size` 显示的表大小可能远大于真实数据量——膨胀就是从这里来的。

## 元组头的 xmin 与 xmax

PostgreSQL 的每个元组头部都有两个关键字段：

| 字段 | 含义 |
|---|---|
| `xmin` | 插入这个元组的事务 ID |
| `xmax` | 删除或更新这个元组的事务 ID，未删除则为 0 |
| `ctid` | 元组在页内的物理位置（块号 + 偏移） |
| `infomask` | 标志位，记录是否已提交、是否被锁等 |

`UPDATE` 在 PostgreSQL 里不是原地改，而是**写一个新元组，把旧元组的 `xmax` 置为当前事务 ID**。所以一次更新会让表里多出一行物理记录。`DELETE` 则是只设置 `xmax`，空间立刻不可用但没被回收。只有 vacuum 确认没有任何快照需要旧元组后，才把它的空间标记为可复用。

这种「不原地更新」的设计还带来一个副作用：每个元组的物理位置会变，所以 `ctid` 会变；而 PostgreSQL 的索引里存的是 `ctid`，因此**更新索引列必然要写新索引项**。如果更新的列不在任何索引里，并且新元组能放在同一个页上，则可以避免索引变更——这就是 HOT（Heap-Only Tuples）优化。

## 可见性判断

判断一个元组对当前快照是否可见，规则大致是：

1. `xmin` 已提交，且早于当前快照，则该元组对本次查询「诞生」了；
2. `xmax` 为空，或未提交，或晚于当前快照，则元组未被删除；
3. 同时满足 1、2，元组可见。

在 READ COMMITTED 下，每条语句取一个新快照，所以同一事务两次查询结果可以不同；在 REPEATABLE READ 下，事务级快照固定，两次查询结果一致。PostgreSQL 的 RR 实现比 MySQL 更严格，因为它用快照隔离，不会出现 MySQL 那种「快照读一致但当前读看到新数据」的分裂。

版本差异：PostgreSQL 15 起，`READ COMMITTED` 下 `MERGE` 语句会重新检查目标行（避免并发更新导致的行丢失），这是 15 新增 `MERGE` 时的重要语义细节；14 及之前没有 `MERGE`。此外 15 起统计信息收集、并行查询的默认行为也有调整，做性能对比时要锁定版本。

## HOT 与 fillfactor

HOT 生效的条件很严格：

- 更新的列不在任何索引中；
- 新版本能放进**同一个页**的空闲空间里。

因此留出页内空闲空间很关键，这就是 `fillfactor` 的作用：

```sql
-- 对更新频繁、且有索引的表，预留页内空间给 HOT 更新
ALTER TABLE orders SET (fillfactor = 70);
VACUUM FULL orders;   -- 让新 fillfactor 立即生效（会锁表）
```

`fillfactor` 默认 100（写满整页），设为 70 表示每页留 30% 空间。代价是表变大、顺序扫描要读更多页；收益是更新时不必新建索引项，也减少页分裂。频繁更新的表通常取 70 到 90，纯追加的日志表保持 100。

> HOT 失败时，一次 `UPDATE` 会产生一条新索引项，并把旧索引项标为 dead。索引膨胀往往比表膨胀更难察觉，因为 `pg_relation_size` 只看表、`pg_indexes_size` 才看索引。

## 表膨胀与 vacuum

vacuum 做三件事：清理死元组、冻结老事务 ID、更新可见性映射（visibility map）。其中可见性映射决定了 **index-only scan** 能不能用：只有页上所有元组都可见（all-visible），索引扫描才能跳过回表。

```sql
-- 查看死元组数量与最近一次自动清理时间
SELECT relname, n_live_tup, n_dead_tup,
       round(100.0 * n_dead_tup / NULLIF(n_live_tup + n_dead_tup, 0), 1) AS dead_pct,
       last_autovacuum, last_autoanalyze
FROM pg_stat_user_tables
ORDER BY n_dead_tup DESC
LIMIT 10;
```

`dead_pct` 长期高于 20% 说明 autovacuum 跟不上。`last_autovacuum` 为 NULL 则可能是从来没被自动清理过——常见原因是表很大但阈值设置不合理。

autovacuum 的触发条件是：`死元组数 > autovacuum_vacuum_threshold + autovacuum_vacuum_scale_factor × 表行数`，默认阈值 50、系数 0.2。这意味着 1 亿行的表要累积 2000 万死元组才会触发清理，此时膨胀已经非常严重。解决办法是按表单独调低系数：

```sql
ALTER TABLE orders SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_vacuum_threshold = 1000,
  autovacuum_analyze_scale_factor = 0.01
);
```

## 事务 ID 回卷

PostgreSQL 的事务 ID 是 32 位，约 42 亿个。`xmin` 的比较依赖「模 2^32 的环形」语义，超出范围会发生回卷（wraparound），历史数据会被误判为未来数据而「消失」。防回卷靠 vacuum 冻结（freeze）：把足够老的元组的 `xmin` 改写为 `FrozenTransactionId`，让它永远可见。

| 参数 | 默认值 | 作用 |
|---|---|---|
| `vacuum_freeze_min_age` | 5000 万 | 超过该年龄的元组可以被冻结 |
| `vacuum_freeze_max_age` | 2 亿 | 超过该年龄会触发防回卷 vacuum |
| `autovacuum_freeze_max_age` | 2 亿 | 同上，针对 autovacuum |
| `autovacuum_max_workers` | 3 | 自动清理工作进程数 |

如果数据库长期无人清理，达到 `autovacuum_freeze_max_age` 时会强制发起一场防回卷 vacuum，此时可能持续数小时并消耗大量 IO。PostgreSQL 15 起对这一点有更积极的告警与监控视图（`pg_stat_progress_vacuum` 可看进度）。实际运维里应监控 `age(datfrozenxid)`：

```sql
SELECT datname, age(datfrozenxid) AS xid_age,
       round(100.0 * age(datfrozenxid) / 2000000000, 1) AS pct
FROM pg_database
ORDER BY xid_age DESC;
```

## 长事务与复制槽

vacuum 只能清理「对所有活跃快照都不可见」的元组。所以只要有长事务、`idle in transaction` 会话、未消费的复制槽（replication slot）或未提交的预备事务（prepared transaction），vacuum 就无法推进，表会持续膨胀。这是 PostgreSQL 生产事故里最常见的成因之一。

定位方法：

```sql
-- 找出持有最老快照的会话
SELECT pid, state, xact_start, backend_xmin, query
FROM pg_stat_activity
WHERE backend_xmin IS NOT NULL
ORDER BY age(backend_xmin) DESC
LIMIT 5;

-- 查看复制槽的活跃状态
SELECT slot_name, active, age(xmin), age(catalog_xmin)
FROM pg_replication_slots;
```

处理方式：设置 `idle_in_transaction_session_timeout`（如 10 分钟）自动断开长时间处于事务中的空闲会话；给复制槽设 `max_slot_wal_keep_size`（PG 13+）避免 WAL 无限堆积；定期检查 `pg_prepared_xacts`。

最后是几个取舍：`VACUUM FULL` 会重写整表并持有 `ACCESS EXCLUSIVE` 锁，线上不可用，替代方案是 `pg_repack` 或 `pg_squeeze` 这类在线重写工具；`VACUUM (PARALLEL n)` 需要 PG 13+ 且要显式开启并行；日常维护只需保证 autovacuum 参数合理，而不是靠手工 `VACUUM` 救火。另外，调整 `maintenance_work_mem` 会显著影响 vacuum 扫描索引的速度，PG 17 起 vacuum 的内存使用进一步优化，可以给到几百 MB。

## 选型时的对照

把两种 MVCC 放在一起看，能更清楚各自的适用场景：

| 维度 | InnoDB | PostgreSQL |
|---|---|---|
| 旧版本存放 | undo log，按链回溯 | 堆文件内，同页并存 |
| 读旧版本成本 | 沿链回溯，链长则慢 | 直接过滤元组，成本恒定 |
| 空间回收 | purge 后台清理 undo | vacuum 清理死元组 |
| 更新行为 | 原地改当前行 | 写新元组 + 改 xmax |
| 主要运维风险 | 长事务导致 undo 膨胀 | 长事务导致表膨胀与回卷风险 |
| 二级索引更新 | 只更新变化的索引 | 所有索引都可能新增条目 |

PostgreSQL 的模型让读性能更可预测，但把复杂度转移到了空间管理上；InnoDB 的空间管理更简单，代价是长版本链上的读变慢。两者共同的敌人都是**长事务**——它同时阻止 undo 回收与 vacuum 推进，这也是为什么生产环境里「监控最老事务」比监控 QPS 更能提前发现问题。

一个实践细节：PostgreSQL 的 `autovacuum` 不会阻塞普通读写，但它和 DDL 会争锁；`VACUUM FULL`、`REINDEX` 之类会拿排他锁，必须安排在维护窗口。MySQL 的 `OPTIMIZE TABLE` 同样如此。两边都需要把「表维护」当成排期任务，而不是随手执行的命令。

## 参考资料

- PostgreSQL 文档：Routine Vacuuming
- PostgreSQL 文档：Concurrency Control（MVCC）
- PostgreSQL 文档：Vacuuming and Analyzing（配置参数）
- 《PostgreSQL 技术内幕：事务处理深度探索》
