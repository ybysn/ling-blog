---
title: MySQL 索引与 EXPLAIN：从 B+ 树到看懂执行计划
slug: mysql-index-and-explain
date: 2026-11-28
description: 为什么 MySQL 用 B+ 树做索引？聚簇索引和二级索引如何影响查询？联合索引的最左前缀原则怎么用？以及如何读懂 EXPLAIN 的关键列并定位慢查询。
category: 数据库
tags: [MySQL, 索引, SQL, 性能优化]
seeAlso: [b-tree-and-b-plus-tree, innodb-index-page-internals, mysql-join-algorithms, query-optimizer-cost]
aliases: [MySQL 索引, EXPLAIN, 执行计划]
---

一张上亿行的表，一次等值查询只要三四次磁盘 IO——这不是缓存起了作用，而是索引选对了结构。B+ 树为什么胜出、聚簇索引与二级索引为什么会有「回表」、联合索引的最左前缀怎么算命中，都决定了一条 SQL 快不快。再加上怎样读懂 EXPLAIN 的关键列、哪些写法会让索引悄悄失效，慢查询才有得治。

## 为什么是 B+ 树

MySQL（InnoDB）的索引底层是 **B+ 树**，而不是二叉树或哈希表：

- 二叉树：数据量大时树高过高，一次查询要读很多次磁盘。
- 哈希表：等值查询快，但不支持范围查询和排序。
- B+ 树：**矮胖**的多叉结构，3～4 层就能存上亿条记录；**只有叶子节点存数据**，叶子之间用链表相连，天然适合范围扫描与 `ORDER BY`。

以页大小 16KB、一行约 1KB 估算：一个页能放约 16 条记录，一层指针上千个，三层 B+ 树可容纳千万级数据，一次查询只需 3 次磁盘 IO。

这个估算里真正关键的是「一层能放多少个指针」。非叶子节点只存 `(索引键, 页号)`，不存整行，所以一个 16KB 页能放上千个指针，扇出（fan-out）非常大。树高约等于 `log(行数) / log(扇出)`：扇出 1000 时，三层就能覆盖十亿级记录。这也解释了为什么 B+ 树要尽量让节点「满」——填充因子低会让树变高，多一次磁盘 IO。

和 B 树对比更清楚：

| 特性 | B 树 | B+ 树 |
|---|---|---|
| 数据存放位置 | 每个节点都存数据 | 只有叶子节点存数据 |
| 非叶子节点扇出 | 小（要留空间放数据） | 大（只放键和指针） |
| 范围查询 | 需中序回溯，跨节点跳转 | 叶子链表顺序扫描 |
| 树高（同数据量） | 较高 | 较低 |
| 查询稳定性 | 命中内部节点即可返回，耗时不定 | 都要走到叶子，耗时稳定 |

「耗时稳定」这点常被忽略：B+ 树的任何等值查询都恰好走到叶子，路径长度相同，性能可预测，这对数据库的延迟表现很重要。

## 聚簇索引与二级索引

InnoDB 的表就是按主键组织的一棵 B+ 树（**聚簇索引**），叶子节点存的是整行数据。

其他索引叫**二级索引**（辅助索引），叶子节点存的是**索引列 + 主键值**。所以用二级索引查非索引字段，需要先在二级索引树里找到主键，再回聚簇索引查整行，这一步叫**回表**。

```sql
-- 假设 idx_name (name) 是二级索引
SELECT * FROM users WHERE name = '凌';
-- 1. 在 idx_name 树中找到 name='凌' 对应的主键 id
-- 2. 拿 id 回聚簇索引取出整行（回表）
```

**覆盖索引**可以避免回表：查询列全部包含在索引里时，直接从二级索引返回结果。

```sql
SELECT id, name FROM users WHERE name = '凌';  -- 无需回表
```

回表的代价是「一次二级索引查询可能变成 N 次主键查询」。如果 `name='凌'` 命中 1000 行，就是 1 次二级索引扫描加 1000 次主键查找。优化器算过成本后，如果判断回表太贵，可能干脆放弃索引走全表扫描——这就是有时候「明明有索引却没用上」的原因。想看优化器怎么算的，用：

```sql
EXPLAIN FORMAT=JSON SELECT * FROM users WHERE name = '凌'\G
```

输出里的 `query_cost`、`cost_info` 会给出各方案的成本估算。

主键选择也影响很大。InnoDB 的主键建议满足三点：**单调递增**（避免页分裂）、**尽量短**（二级索引都要存主键值，主键越长所有二级索引越大）、**不更新**（更新主键等于整行搬家）。用 UUID 做主键的问题就在这里：随机插入导致频繁页分裂，而每个二级索引都要多存一份主键——`BINARY(16)` 是 16 字节，用 `CHAR(36)` 存文本就是 36 字节以上。

## 联合索引与最左前缀

`INDEX idx_abc (a, b, c)` 的排序方式是：先按 a 排，a 相同按 b 排，再按 c 排。因此：

- `WHERE a = ?` ✅ 用得上
- `WHERE a = ? AND b = ?` ✅ 用得上
- `WHERE a = ? AND b = ? AND c = ?` ✅ 用得上
- `WHERE b = ?` ❌ 用不上（缺少最左列）
- `WHERE a = ? AND c = ?` ⚠️ 只用到 a

范围查询会中断后续列的索引使用：`WHERE a = ? AND b > ? AND c = ?` 中，`c` 用不上索引排序。

原因在于索引是字典序排列的：在 `a = 1` 这个前缀下，`b` 有序；但 `b > 5` 是一个范围，落在范围内的行里 `c` 并不全局有序，所以 `c` 无法继续用索引定位，只能在取出的行上逐行过滤。这也是为什么「等值列在前、范围列在后」是联合索引的排列原则：把等值条件放在左边，范围条件放右边，可以多利用一列。

还有一个细节：`ORDER BY` 也能用上索引。如果 `idx_abc (a, b, c)` 存在，`WHERE a = 1 ORDER BY b, c` 可以免排序；而 `ORDER BY c` 或 `ORDER BY b DESC, c ASC` 通常不行。同一个索引，既可以加速过滤，也可以加速排序，规划索引时要一起考虑。

**索引下推**（Index Condition Pushdown）是 MySQL 5.6+ 的优化：把 `WHERE` 中能用于索引的过滤条件下推到存储引擎层，在回表前先过滤，减少回表次数。

## 读懂 EXPLAIN

```sql
EXPLAIN SELECT * FROM orders WHERE user_id = 100 AND status = 'paid';
```

| 列 | 关注点 |
|---|---|
| `type` | 访问类型，从好到差：`system > const > eq_ref > ref > range > index > ALL` |
| `key` | 实际用到的索引，`NULL` 表示没用索引 |
| `rows` | 预估扫描行数，越小越好 |
| `Extra` | 关键信息，见下表 |

`Extra` 里最该关注的：

- `Using index`：用了覆盖索引，很好；
- `Using where`：在服务层做了过滤，常见但需注意是否扫描过多；
- `Using filesort`：需要额外排序，考虑让索引顺序匹配 `ORDER BY`；
- `Using temporary`：用了临时表，常见于 `GROUP BY` 或 `DISTINCT`，需警惕。

`type` 的几个等级值得再细分一下：

| type | 含义 | 典型场景 |
|---|---|---|
| `const` | 通过主键或唯一索引命中至多一行 | `WHERE id = 1` |
| `eq_ref` | 关联查询中，被驱动表通过唯一索引命中一行 | `JOIN` 中走主键 |
| `ref` | 通过非唯一索引命中多行 | `WHERE user_id = 100` |
| `range` | 索引范围扫描 | `WHERE id BETWEEN 1 AND 100` |
| `index` | 全索引扫描（比全表好一点） | 覆盖索引但无过滤条件 |
| `ALL` | 全表扫描 | 无可用索引 |

`key_len` 是个很有用的列，它告诉你**索引实际用了多少字节**。用 `key_len` 反推用了几列，可以验证最左前缀是否真的生效：`int` 非空列是 4 字节，`varchar(50)` 的 `utf8mb4` 是 `50*4+2` 字节，如果 `key_len` 只有第一列的长度，说明后面的列没用到。

MySQL 8.0.18 起提供 `EXPLAIN ANALYZE`，它会给出**实际**执行耗时和行数，和优化器的估算对比能直接看出偏差：

```sql
EXPLAIN ANALYZE SELECT * FROM orders WHERE user_id = 100 AND status = 'paid';
```

注意它**会真的执行**这条语句，写操作不要随手跑。`EXPLAIN ANALYZE` 对 `INSERT`、`UPDATE`、`DELETE` 也能用，但会把改动落到数据里，测试环境之外要谨慎。

如果 `actual rows` 远大于 `estimated rows`，说明统计信息不准，可以 `ANALYZE TABLE orders;` 重新采样，或者考虑建更合适的索引。

## 索引失效的常见场景

1. **对索引列做运算或函数**：`WHERE DATE(created_at) = '2026-01-01'` 用不上 `created_at` 索引，应改为范围查询。
2. **隐式类型转换**：`WHERE phone = 13800000000`（phone 是 varchar）会触发转换，索引失效。
3. **前导模糊**：`LIKE '%关键词'` 用不上索引；`LIKE '关键词%'` 可以。
4. **`OR` 条件中有列没索引**：可能退化为全表扫描。
5. **违反最左前缀**：见上节。

把第 1 条改写成能走索引的形式，是很常见的优化动作：

```sql
-- 走不了索引
WHERE DATE(created_at) = '2026-01-01'
-- 改写为范围查询，走索引
WHERE created_at >= '2026-01-01 00:00:00'
  AND created_at <  '2026-01-02 00:00:00'
```

第 2 条的反向情况也成立：`phone` 是 `bigint` 而参数传了字符串 `'13800000000'`，MySQL 会把字符串转成数字，索引仍可用；但如果 `phone` 是 `varchar` 而参数是数字，就会把**列**转成数字，导致索引失效。判断原则是：**转换发生在列上就失效，发生在常量上就没事**。

## 慢查询定位

```sql
-- 开启慢日志（在 my.cnf 中配置）
slow_query_log = 1
long_query_time = 1
slow_query_log_file = /var/log/mysql/slow.log
```

用 `mysqldumpslow` 或 `pt-query-digest` 汇总慢日志，按总耗时排序，优先优化 Top 3。

`long_query_time` 支持小数（如 `0.5`），但要注意它记录的是**执行时间**，不含锁等待时间。锁等待要看 `innodb_lock_wait_timeout` 相关的监控或者 `performance_schema`。

动态开启不用重启：

```sql
SET GLOBAL slow_query_log = 'ON';
SET GLOBAL long_query_time = 0.5;
SHOW VARIABLES LIKE 'slow_query_log%';
```

另外两个值得开的开关：`log_queries_not_using_indexes`（记录没用索引的语句，但高并发下会刷爆日志，只建议短时间开）和 `performance_schema`（可以按 SQL 模板统计执行次数与耗时分布）。

定位到慢 SQL 之后，分析顺序建议是：先看 `EXPLAIN` 的 `type` 和 `rows`，再看 `Extra` 有没有 `filesort` 或 `temporary`，最后用 `EXPLAIN ANALYZE` 验证实际行数。改完索引再用同样的方式对比 `rows` 和耗时，确认真的变快，而不是只靠感觉。

## 参考资料

- MySQL 8.0 Reference Manual：Optimization and Indexes
- MySQL 8.0 Reference Manual：EXPLAIN Output Format
- 官方文档：Index Condition Pushdown Optimization
