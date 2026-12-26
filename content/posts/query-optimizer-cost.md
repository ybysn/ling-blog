---
title: 查询优化器与代价估算
slug: query-optimizer-cost
date: 2026-10-21
description: 优化器如何把 SQL 变成执行计划：统计信息从哪来、代价模型怎么算、连接顺序如何枚举，以及估算失真时的修复思路。
category: 数据库
tags: [优化器, 代价模型, SQL]
---

同一条 SQL 换一种写法，执行计划就可能从走索引变成全表扫描。优化器并不真懂语义，它按等价规则改写、按统计信息估算代价，再挑一个自认为最便宜的计划——估算一旦失真，选出来的往往是最坏的那个。这篇讲统计信息如何采样、代价模型怎么算、连接顺序如何枚举，以及估算偏差出现时该调哪几个参数、直方图能补上什么。

## 优化器在做什么

一条 SQL 声明的是「要什么」，执行计划决定的是「怎么拿」。优化器的工作是在可能的执行方案里挑一个代价最小的：

1. **逻辑重写**：子查询展开、谓词下推、常量折叠、外连接转内连接、`IN` 改半连接等；
2. **物理枚举**：选哪个索引、用哪种访问路径、多表按什么顺序连接、用哪种连接算法；
3. **代价估算**：给每个候选方案算一个数，取最小值。

这三步里，最容易出错的是第三步。因为它依赖**统计信息**——而统计信息永远滞后于数据。

> 优化器不是「理解」SQL 的语义，它只是按规则做等价变换再算代价。所以一个在语义上等价、写法不同的 SQL，可能得到完全不同的执行计划；反过来，一个看起来「更清晰」的写法也可能更慢。

## 统计信息从哪来

InnoDB 为每个索引维护一份统计：索引的**区分度**（cardinality，不重复值的数量）和平均行长等。它有两种采集方式：

| 方式 | 参数 | 特点 |
|---|---|---|
| 持久化统计 | `innodb_stats_persistent = ON`（8.0 默认） | 存到 `mysql.innodb_index_stats`，重启不丢 |
| 非持久化统计 | `innodb_stats_persistent = OFF` | 只存内存，重启或定期重新采样 |

采集时 InnoDB 从索引中随机取若干个页（`innodb_stats_persistent_sample_pages`，默认 20），统计这些页上不同值的个数，再推算全表的 cardinality。页数越多越准，代价是采样更慢。

```sql
-- 查看索引统计信息
SELECT table_name, index_name, stat_name, stat_value, stat_description
FROM mysql.innodb_index_stats
WHERE table_name = 'orders'
ORDER BY index_name, stat_name;

-- 手工重新采集（大表会耗时）
ANALYZE TABLE orders;

-- 临时把采样页数调大再采集
SET SESSION innodb_stats_persistent_sample_pages = 200;
ANALYZE TABLE orders;
```

估算失真的常见原因就是采样太少：一个 1 亿行的表只采样 20 个页，如果某列的值分布极度不均（比如 `status` 99% 是 `paid`），抽样很可能看不到那 1% 的 `refunded`，导致 `WHERE status = 'refunded'` 被估成「返回很多行」，优化器放弃索引改走全表扫描。

MySQL 8.0 引入了**直方图**（histogram），可以针对没有索引的列做分布统计：

```sql
ANALYZE TABLE orders UPDATE HISTOGRAM ON status, amount WITH 32 BUCKETS;
SELECT * FROM information_schema.COLUMN_STATISTICS
WHERE TABLE_NAME = 'orders';
```

直方图能显著改善「非索引列过滤」的估算精度，但要注意它不会被自动更新——表数据变化后必须手工重新 `ANALYZE ... UPDATE HISTOGRAM`，否则会给出过时的估计。8.0.19 起支持设置 `histogram_generation_max_mem_size` 控制内存，8.0.21 之后统计采集的并行度也有改善。

## 代价模型

MySQL 的代价模型把成本分成两类：

- **IO 成本**：读一个页面的代价。默认全表扫描的 IO 成本是 1.0（`io_block_read_cost`），二级索引扫描是 1.0，顺序读略低；
- **CPU 成本**：比较一行、判断一个条件的代价。默认是 0.2（`cpu_tuple_cost`）。

所以「全表扫描 10000 行」的代价约是 `10000 × (1.0 + 0.2) = 12000`，而「索引扫描 100 行 + 回表 100 次」的代价约是 `100 × (1.0 + 0.2) + 100 × 1.0 = 220`。优化器就是拿这些数字比较。

```sql
-- 查看优化器的实际估算（8.0 支持 FORMAT=JSON 输出 cost_info）
EXPLAIN FORMAT=JSON
SELECT * FROM orders WHERE user_id = 100 AND status = 'paid';

-- 8.0.16+ 的树形输出更直观
EXPLAIN FORMAT=TREE
SELECT * FROM orders WHERE user_id = 100 AND status = 'paid';
```

代价模型是**可配置的**，`mysql.server_cost` 和 `mysql.engine_cost` 两张表存着这些系数，可以 `UPDATE` 后 `FLUSH OPTIMIZER_COSTS` 生效。但除非有非常明确的依据，不建议改——改完之后全实例所有查询的估算都会变，很难验证收益。

PostgreSQL 的代价模型更细一些，参数也更多：`seq_page_cost`（默认 1.0）、`random_page_cost`（默认 4.0）、`cpu_tuple_cost`（0.01）、`cpu_index_tuple_cost`（0.005）。在 SSD 上，随机读和顺序读的差距远没有 4 倍，所以很多团队会把 `random_page_cost` 调到 1.1 到 1.5。PG 15 之后官方建议也是「用真实测得的比值」，可以用 `pg_stat_statements` 加 `EXPLAIN (ANALYZE, BUFFERS)` 反推。

## 连接顺序的枚举

多表连接时，优化器的搜索空间是阶乘级：n 张表有 n! 种顺序。MySQL 的做法是：

- 表数量少时（默认不超过 `optimizer_search_depth` 限制），穷举并考虑索引选择；
- 表数量多时，使用**贪心**策略：每次挑一个「当前代价最小」的表加入，逐步扩展。

贪心会漏掉全局最优解。这就是为什么三张以上大表连接时，`EXPLAIN` 给出的顺序有时明显不优。控制搜索深度的参数是 `optimizer_search_depth`（默认 62，即基本穷举），设小可以加速优化过程但牺牲计划质量。

PostgreSQL 用的则是动态规划（`geqo` 遗传算法用于表数超过 `geqo_threshold` 时）。PG 的 `join_collapse_limit`、`from_collapse_limit`（默认 8）决定了显式 `JOIN` 与子查询能否被展平后一起优化。

## 估算失真怎么修

| 症状 | 检查点 | 处理 |
|---|---|---|
| 预估行数与实际差几个数量级 | `EXPLAIN ANALYZE` 的 `rows` 与 `actual rows` | 更新统计信息、加直方图 |
| 有索引却不用 | `possible_keys` 有值但 `key` 为 NULL | 看是否选择性差、是否隐式转换 |
| 连接顺序明显不合理 | 驱动表行数远超被驱动表 | 用 hint 验证，再补索引或调统计 |
| 计划突然变差 | 统计信息刚被刷新 | 检查是否有 `ANALYZE` 引发的回归 |

几个可靠的做法：

```sql
-- 用 optimizer hint 验证某个索引是否更优（8.0 语法，仅用于验证）
SELECT /*+ INDEX(orders idx_user_status) */ *
FROM orders WHERE user_id = 100 AND status = 'paid';

-- 强制优化器重新考虑索引（清除索引统计缓存）
ANALYZE TABLE orders;
```

Hint 只应作为**诊断工具**，不要长期留在代码里——数据分布一变，硬编码的索引选择就成了新的问题。

> 优化器再聪明也只看统计信息，不看业务语义。真正的优化顺序是：先消灭全表扫描和隐式转换，再考虑索引覆盖，最后才去调优化器参数。多数「优化器选错了」的案例，其实是统计信息过期或 SQL 写法阻断了优化。

## 索引合并与 MRR

除了「单索引扫描」和「全表扫描」，MySQL 还有几种容易被忽略的访问路径：

- **索引合并**（index merge）：`WHERE a = 1 OR b = 2` 时，如果 `a`、`b` 各有索引，优化器可能分别扫描两个索引再求并集（`Using union(idx_a, idx_b)`）。它省了全表扫描，但代价是多路随机读加合并，通常不如一个合适的联合索引。
- **MRR**（Multi-Range Read）：把二级索引查到的主键先收集起来排序，再按主键顺序回表，把随机读变成顺序读。`EXPLAIN` 的 `Extra` 里出现 `Using MRR` 表示命中。它受 `optimizer_switch='mrr=on'` 与 `read_rnd_buffer_size` 控制。
- **索引条件下推**（ICP）：把 `WHERE` 中能用索引判断的条件下推到存储引擎层，在回表前先过滤。`Extra` 显示 `Using index condition`。

这三种优化都是「在现有索引结构上少读几行」的思路，无法突破索引本身的限制。如果查询模式稳定、条件组合固定，联合索引通常比依赖索引合并更可靠，因为后者的代价估算波动大，计划可能在不同数据量下反复跳变。

```sql
-- 观察 MRR 与 ICP 是否生效
EXPLAIN SELECT * FROM orders WHERE user_id = 100 AND status = 'paid'\G
-- Extra: Using index condition; Using MRR
```

## 统计信息的更新时机

`innodb_stats_auto_recalc`（8.0 默认开启）会在表数据变更超过约 10% 时触发自动重算。这个「10%」是估算值，且只对持久化统计生效。对于写入极其频繁的表，自动重算可能一直追不上变化，此时手工 `ANALYZE TABLE` 是必要的运维动作——建议放在业务低峰，并配合监控确认执行前后的计划变化。

PostgreSQL 侧的对应机制是 autovacuum 里的 analyze 阶段，触发条件是 `autovacuum_analyze_threshold + autovacuum_analyze_scale_factor × 行数`，默认 50 和 0.1。PG 15 起可以用 `pg_stat_progress_analyze` 观察进度。两边共同的建议是：**大表把 scale_factor 调小**，否则 1 亿行的表要变更 1000 万行才会重新收集统计信息，中间这段时间优化器一直在用旧数据做决策。

一个容易踩的坑是 `ANALYZE TABLE` 与 `ANALYZE` 的混淆：MySQL 里 `ANALYZE TABLE` 重新采集索引统计，`EXPLAIN ANALYZE` 是执行并报告实际耗时；PostgreSQL 里 `ANALYZE` 是收集统计信息，`EXPLAIN ANALYZE` 同样是真实执行。写运维脚本时务必区分，后者对写操作会真的改数据。

## 参考资料

- MySQL 8.0 Reference Manual：Optimizer Statistics
- MySQL 8.0 Reference Manual：Controlling the Query Optimizer
- PostgreSQL 文档：Planner Cost Constants
- 《数据库系统概念》（第 6 版），第 16 章 查询优化
