---
title: MySQL JOIN 算法：NLJ、BNL 与 Hash Join
slug: mysql-join-algorithms
date: 2026-10-25
description: 从嵌套循环到块嵌套循环再到 Hash Join，讲清三种连接算法的执行过程、驱动表的选择逻辑，以及驱动表选错时的排查手段。
category: 数据库
tags: [MySQL, 查询优化, JOIN]
---

两条表的连接，如果内层每次都要扫全表，代价是行数相乘；内层连接列上有索引，就降到对数级——这两种代价相差几十万倍。所以驱动表选谁、被驱动表上有没有索引，几乎决定了一条 JOIN 的命运。嵌套循环、块嵌套循环与 Hash Join 各自的执行过程，驱动表按什么标准选，以及选错时怎么查出来，是下面要过的几节。

## 连接的本质是嵌套循环

SQL 的 `JOIN` 声明的是「结果集合」，不指定算法；具体怎么把两张表拼起来，由优化器决定。最朴素的实现就是嵌套循环：对左表的每一行，去右表里找匹配的行。

```sql
-- 逻辑上等价于一次嵌套循环
SELECT o.id, o.amount, u.name
FROM orders o
JOIN users u ON u.id = o.user_id
WHERE o.status = 'paid';
```

这里左表 `orders` 是**驱动表**（外层循环），右表 `users` 是**被驱动表**（内层循环）。如果内层循环每次都要全表扫描，代价就是 `rows(orders) × rows(users)`；如果被驱动表的连接列上有索引，内层每次是 O(log n) 的等值查找，总代价是 `rows(orders) × log(rows(users))`。

这个差距是几十万倍级别的，所以**连接算法优化的第一原则是：让被驱动表的连接列上有可用索引**。

## Nested-Loop Join

当被驱动表的连接列有索引时，MySQL 用 NLJ：

```sql
EXPLAIN FORMAT=tree
SELECT o.id, u.name
FROM orders o
JOIN users u ON u.id = o.user_id
WHERE o.user_id = 100;
```

`FORMAT=tree` 从 MySQL 8.0.16 起支持，比传统表格输出更容易看出谁在驱动：

```text
-> Nested loop inner join
    -> Index lookup on o using idx_user (user_id=100)
    -> Single-row index lookup on u using PRIMARY (id=o.user_id)
```

注意 `EXPLAIN` 输出中，**第一行出现的表是驱动表**。传统格式里可以用 `id` 列辅助判断，但不如 tree 格式直观。判断方向的另一个依据是 `EXPLAIN ANALYZE` 里各节点的 `(actual rows=...)`：驱动表的行数乘以内层每次的查找成本，就是总 IO 量。

优化器选择驱动表的标准很简单：**小表驱动大表**。这里的「小」是按过滤后预估行数算的，不是按表的总行数。所以 `orders` 有索引过滤、`users` 没有过滤条件时，可能 `users` 才是驱动表。

## Block Nested-Loop 与 Hash Join

被驱动表没有索引时，内层只能全表扫描。为了减少扫描次数，MySQL 5.7 之前用 **BNL**（Block Nested-Loop）：把驱动表的数据读入内存的 `join_buffer`，然后只扫描被驱动表一遍，在 buffer 里做匹配。`join_buffer_size` 决定 buffer 能装多少行，装不下就要分批，分批越多扫描次数越多。

BNL 的问题很致命：它在 join buffer 里做的是**等值匹配之外还要逐行比较**，时间复杂度仍是 O(n×m) 的乘法级，只是常数小了一点；而且被驱动表被反复扫描，`Using join buffer (Block Nested Loop)` 在 `Extra` 里出现时基本等于「这条 SQL 没救了」。

MySQL 8.0.18 引入了 **Hash Join**：用连接列做哈希，把驱动表（较小的表）建成哈希表，被驱动表扫描一遍逐个探测。复杂度从 O(n×m) 降到 O(n+m)。8.0.20 起 Hash Join 也支持等值条件与半连接（`IN`、`EXISTS`、`NOT EXISTS`）的转换，BNL 基本被取代。

```sql
-- MySQL 8.0.18+：无可用索引的等值连接会走 Hash Join
EXPLAIN FORMAT=tree
SELECT o.id, u.name
FROM orders o
JOIN users u ON u.email = o.user_email;

-- 输出中会出现：
-- -> Inner hash join (u.email = o.user_email)
--      -> Table scan on u
--      -> Hash
--          -> Table scan on o
```

> 8.0.18 的 Hash Join 只支持等值条件；8.0.20 起扩展到了非等值（`<`、`>`、`<>`）与半连接。如果你的版本低于 8.0.18，那么「没有索引的等值连接」只能走 BNL，唯一的出路是建索引或改写 SQL。

Hash Join 的代价模型里，哈希表占内存是主要变量。MySQL 会按需扩大哈希表，如果超过 `join_buffer_size` 允许的上限，就会退化成「分片哈希」（一个分片落盘、逐个处理），性能显著下降。所以调大 `join_buffer_size` 对 Hash Join 有效，但要留意它的上限和每连接独占的特性——并发高时盲目调大会吃光内存。

## 驱动表选错的排查

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 被驱动表 `type=ALL`、`Extra` 有 `Using join buffer` | 连接列无索引 | 加索引，或确认连接列类型/字符集一致 |
| 驱动表预估行数远小于实际 | 统计信息过期 | `ANALYZE TABLE`，或调整 `innodb_stats_persistent_sample_pages` |
| 大表驱动小表 | 过滤条件选择性被低估 | 用 `STRAIGHT_JOIN` 或 `JOIN_ORDER` 提示临时验证 |
| 隐式类型转换导致索引失效 | 连接列类型不一致 | 统一类型，如 `varchar` 与 `bigint` 不要直接比较 |
| 字符集/排序规则不一致 | 表间 `collation` 不同 | 统一 `utf8mb4_0900_ai_ci`，否则索引失效且会触发转换 |

一个典型的坑：`orders.user_id` 是 `bigint`，`users.id` 是 `varchar`。MySQL 会把 `varchar` 那侧转成数字，导致 `users` 的主键索引失效，本该走 NLJ 的查询退化成 Hash Join 或 BNL。用 `EXPLAIN` 看 `type` 与 `key` 就能发现。

另一个常见坑是 **`LEFT JOIN` 的过滤条件位置**。把被驱动表的条件写在 `WHERE` 里，会让外连接语义变成内连接：

```sql
-- 语义错误：把「左表全部 + 右表匹配」写成了「内连接」
SELECT o.id, u.name
FROM orders o
LEFT JOIN users u ON u.id = o.user_id
WHERE u.status = 'active';

-- 正确写法：条件放 ON 里，保留左表所有行
SELECT o.id, u.name
FROM orders o
LEFT JOIN users u ON u.id = o.user_id AND u.status = 'active';
```

`LEFT JOIN` 下优化器通常把左表固定为驱动表（因为要保留左表全部行），这会让「大表做驱动表」的情况无法通过交换顺序来优化。这时可以考虑把 `LEFT JOIN` 改写成 `INNER JOIN`（如果业务上右表一定有匹配），或拆成两次查询在应用层拼接。

## 半连接与派生表

`IN` 和 `EXISTS` 在 MySQL 里会被优化器改写成**半连接**（semijoin），目的是避免把子查询物化成临时表再连接。8.0 提供了五种策略：`FirstMatch`、`LooseScan`、`MaterializeLookup`、`MaterializeScan`、`DuplicateWeedout`。`EXPLAIN` 里 `Select tables optimized away` 或者出现 `FirstMatch` 就说明命中了。

```sql
-- 优化器可能改写为半连接，避免对 orders 做去重
SELECT u.id FROM users u
WHERE u.id IN (SELECT o.user_id FROM orders o WHERE o.status = 'paid');
```

如果子查询里带 `GROUP BY`、`LIMIT`、`UNION` 等，半连接改写可能失败，退化成物化子查询（`Materialize`）。物化会写临时表，如果子查询结果集大，`tmp_table_size` 超限后要落盘，性能断崖式下跌。定位方法是看 `EXPLAIN` 的 `Extra` 里有没有 `Using temporary`。

> 「先 JOIN 再聚合」和「先聚合再 JOIN」结果集大小可能差几个数量级。能在子查询里把行数压到几十行，就不要把几十万行拉出来做 JOIN——这是比换算法更值钱的优化。

## 三种算法怎么选

把前面几节收拢成一张对照表：

| 算法 | 触发条件 | 复杂度 | 内存占用 | 典型信号 |
|---|---|---|---|---|
| Nested-Loop | 被驱动表连接列有索引 | 驱动行数 × log(被驱动行数) | 极小 | `type=ref/eq_ref` |
| Block Nested-Loop | 无索引，MySQL 8.0.18 之前 | 驱动行数 × 被驱动行数 ÷ 批数 | `join_buffer_size` | `Using join buffer (Block Nested Loop)` |
| Hash Join | 无索引的等值连接，8.0.18+ | 驱动行数 + 被驱动行数 | 哈希表，受 `join_buffer_size` 限制 | `Inner hash join` |

选择权不在 SQL 里，而在优化器手里。开发者能做的是改变它的输入：加索引、改类型、统一字符集、让统计信息准确。只有当优化器的估算明显偏离实际时，才考虑用 `STRAIGHT_JOIN` 强行指定驱动顺序——而且要把理由写进注释，否则半年后没人敢动这条 SQL。

Hash Join 有一个容易被忽略的副作用：它把「随机读」变成了「顺序读」，在内存足够时非常快，但它无法利用索引的有序性，因此**不能天然满足 `ORDER BY`**。而 NLJ 沿着索引顺序读被驱动表时，如果索引顺序恰好匹配 `ORDER BY`，可以省掉一次排序。所以有索引的情况下，优化器通常仍偏好 NLJ，不是因为算得快，而是因为少一次 filesort。

最后提醒一点：`EXPLAIN` 显示的算法是优化器的**预判**，真实执行可能因为统计信息不准而偏离。判断算法是否合适，最终要看 `EXPLAIN ANALYZE` 的实际行数与耗时。估算 100 行走 NLJ、实际走了 100 万行，是最典型的「执行计划看起来没问题但查询很慢」的情况。

## 参考资料

- MySQL 8.0 Reference Manual：Nested-Loop Join Algorithms
- MySQL 8.0 Reference Manual：Hash Join Optimization
- MySQL 8.0 Reference Manual：Optimizing Subqueries, Derived Tables, and View References
