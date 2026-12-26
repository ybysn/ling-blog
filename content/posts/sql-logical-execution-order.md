---
title: SQL 逻辑执行顺序与常见误区
slug: sql-logical-execution-order
date: 2026-10-20
description: SQL 各子句的书写顺序不等于执行顺序，理解逻辑执行顺序能解释别名、聚合过滤、窗口函数与 NULL 比较中的大量反直觉现象。
category: 数据库
tags: [SQL, 查询, 语义]
---

聚合函数为什么不能写进 WHERE，SELECT 里起的别名为什么在别处能用、在这里不行？把子句的书写次序当成执行次序，这类问题就只能靠记结论。文章按 FROM、WHERE、GROUP BY、HAVING、SELECT 的实际先后排出八步，用它解释聚合过滤该放在哪一层、窗口函数为何排在后面、NULL 比较的古怪行为，同时提醒这套顺序只是语义模型，不能用来推断引擎真的跑了几次。

## 书写顺序与逻辑顺序

写 SQL 时我们按 `SELECT ... FROM ... WHERE ... GROUP BY ... HAVING ... ORDER BY ... LIMIT` 的顺序书写，但数据库理解它的顺序不一样。逻辑执行顺序大致是：

| 步骤 | 子句 | 作用 |
|---|---|---|
| 1 | `FROM` / `JOIN` | 确定数据源并做连接，生成中间结果集 |
| 2 | `WHERE` | 对行过滤（不能用聚合结果、不能用 SELECT 别名） |
| 3 | `GROUP BY` | 分组，每组一行 |
| 4 | `HAVING` | 对分组过滤 |
| 5 | `SELECT` | 计算表达式、生成别名、窗口函数 |
| 6 | `DISTINCT` | 去重 |
| 7 | `ORDER BY` | 排序（可以用 SELECT 别名） |
| 8 | `LIMIT` / `OFFSET` | 截取 |

这张表几乎能解释所有「为什么这里能用别名、那里不能用」的问题。

> 逻辑执行顺序只是**语义模型**，不是物理执行路径。真实的执行引擎会做谓词下推、投影裁剪、延迟计算等优化，比如 `WHERE` 条件往往在扫描时就被应用，`SELECT` 的表达式也可能延后到输出时才算。用逻辑顺序解释「语义是否合法」，不要用它推断「实际跑了几次」。

## WHERE 与 HAVING 的边界

最经典的例子是聚合函数不能出现在 `WHERE` 里：

```sql
-- 错误：WHERE 在第 2 步执行，此时还没有分组结果
SELECT user_id, COUNT(*) AS cnt
FROM orders
WHERE COUNT(*) > 10
GROUP BY user_id;

-- 正确：HAVING 在第 4 步，可以引用聚合
SELECT user_id, COUNT(*) AS cnt
FROM orders
GROUP BY user_id
HAVING COUNT(*) > 10;
```

同理，`SELECT` 里的别名不能用于 `WHERE`，但可以用于 `ORDER BY`：

```sql
-- 错误：WHERE 执行时还没计算 SELECT 的别名
SELECT amount * 1.1 AS total FROM orders WHERE total > 100;

-- 正确：ORDER BY 在 SELECT 之后，可以用别名
SELECT amount * 1.1 AS total FROM orders ORDER BY total DESC;
```

MySQL 在 `GROUP BY` 和 `HAVING` 中对别名的支持比标准 SQL 宽松（8.0 仍然允许 `HAVING` 引用 `SELECT` 别名），而 PostgreSQL 严格不允许在 `WHERE`/`HAVING` 中用别名。跨数据库移植时要按标准写法，别依赖某个实现的宽容。

## 窗口函数的位置

窗口函数在逻辑上属于 `SELECT` 阶段，所以它**不能出现在 `WHERE` 里**，但可以出现在 `ORDER BY` 里：

```sql
-- 错误：窗口函数在 SELECT 阶段才算，WHERE 看不到
SELECT user_id, amount, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY amount DESC) AS rn
FROM orders
WHERE rn <= 3;

-- 正确：用子查询把窗口结果物化后再过滤
SELECT * FROM (
  SELECT user_id, amount,
         ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY amount DESC) AS rn
  FROM orders
) t
WHERE rn <= 3;
```

第二个写法在 MySQL 8.0 和 PostgreSQL 里都成立（PostgreSQL 还可以用 `WITH` CTE）。要小心的是子查询不一定被物化，优化器可能把外层条件下推，导致窗口函数计算的行数变多——这是「结果对但性能差」的典型场景。

## NULL 与比较

三值逻辑是另一个反直觉的来源。`NULL` 表示未知，任何与它的比较结果都是 `UNKNOWN`，而 `WHERE` 只保留 `TRUE`：

| 表达式 | 结果 |
|---|---|
| `NULL = NULL` | `UNKNOWN`（不是 `TRUE`） |
| `NULL <> NULL` | `UNKNOWN` |
| `NULL + 1` | `NULL` |
| `COALESCE(NULL, 0)` | `0` |
| `NULL IS NULL` | `TRUE` |

因此 `WHERE col <> 'x'` 会漏掉 `col IS NULL` 的行，这是「统计少了数据」的常见原因。

```sql
-- 有 NULL 时，<> 会漏行
SELECT COUNT(*) FROM users WHERE status <> 'active';

-- 显式把 NULL 纳入
SELECT COUNT(*) FROM users WHERE status <> 'active' OR status IS NULL;
```

聚合函数对 `NULL` 的处理也不统一：`COUNT(*)` 统计行数，`COUNT(col)` 忽略 `NULL`，`SUM`/`AVG` 忽略 `NULL`（所以 `AVG` 的分母不是总行数）。还有 `NOT IN` 遇到 `NULL` 的坑：如果子查询返回了 `NULL`，`x NOT IN (1, 2, NULL)` 的结果永远是 `UNKNOWN`，整个查询返回空集。用 `NOT EXISTS` 代替 `NOT IN` 可以规避。

```sql
-- 子查询里可能有 NULL 时，NOT IN 会静默返回空结果
SELECT * FROM users WHERE id NOT IN (SELECT user_id FROM orders);

-- 用 NOT EXISTS 更安全
SELECT * FROM users u
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id);
```

> SQL 的三值逻辑是为了表达「未知」而设计的，代价是必须显式处理 `NULL`。这也是为什么 ORM 生成的 SQL 经常出现 `IS NULL` 判断——它们不是冗余，而是必需。

## 别名与 ORDER BY

`ORDER BY` 在 `SELECT` 之后执行，所以它能引用别名，也能引用不在 `SELECT` 列表里的列（标准 SQL 允许，PostgreSQL 也支持，MySQL 同样支持）。但有一个陷阱：

```sql
-- 排序字段有歧义：是 SELECT 里的别名还是原表的列？
SELECT name AS id FROM users ORDER BY id;
```

在 MySQL 里，`ORDER BY` 优先解析为 `SELECT` 的别名，所以上面按 `name` 排序；在 PostgreSQL 里同样是别名优先。如果两者同名，结果会让人困惑，所以实践中别让别名与列名冲突。

还有 `DISTINCT` 与 `ORDER BY` 的组合：`SELECT DISTINCT a FROM t ORDER BY b` 在 PostgreSQL 里直接报错（`for SELECT DISTINCT, ORDER BY expressions must appear in select list`），因为去重后 `b` 已经不是确定的。MySQL 在 `ONLY_FULL_GROUP_BY` 开启时也会报错。这类错误正是逻辑执行顺序的直接后果。

## 几个常见误区

- **「`GROUP BY` 之后再 `WHERE`」**：写反了，`WHERE` 先于 `GROUP BY`，所以分组前过滤必须写 `WHERE`，分组后过滤写 `HAVING`。把能写进 `WHERE` 的条件下推到 `HAVING`，会让中间结果变大、性能变差。
- **「`LIMIT 1` 一定能拿到某一行」**：没有 `ORDER BY` 时，`LIMIT` 的结果是不确定的，两次查询可能返回不同行。分页必须带确定性的排序键。
- **「`SELECT *` 只影响性能」**：它还会让「加一列」这种看似无害的变更影响所有下游解析，以及让覆盖索引失效。生产代码尽量显式列出需要的列。
- **「`OFFSET 100000 LIMIT 10` 很快」**：`OFFSET` 需要扫描并丢弃前 100000 行，代价随偏移量线性增长。深分页应改用游标（`WHERE id > 上次最大值 ORDER BY id LIMIT 10`）或延迟关联。
- **「`COUNT(*)` 一定比 `COUNT(1)` 慢」**：现代优化器对两者的处理基本一致，不用纠结；真正有差别的是 `COUNT(col)` 需要判断 `NULL`。

## 子查询与连接

逻辑执行顺序也解释了为什么 `IN`、`EXISTS`、`JOIN` 在优化器眼里经常是等价的：它们描述的都是「取两个集合的交集」，优化器会把它们改写成同一种内部表示（半连接）再选物理算法。所以「`EXISTS` 比 `IN` 快」这种说法在 MySQL 8.0 和 PostgreSQL 15 上基本不成立，差别在于优化器能否成功改写。

```sql
-- 三种写法在多数情况下会被优化成同一个计划
SELECT u.* FROM users u WHERE u.id IN (SELECT user_id FROM orders WHERE status = 'paid');
SELECT u.* FROM users u WHERE EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id AND o.status = 'paid');
SELECT u.* FROM users u JOIN (SELECT DISTINCT user_id FROM orders WHERE status = 'paid') o ON o.user_id = u.id;
```

真正会导致性能差异的是**语义上的等价是否成立**：`NOT IN` 遇 `NULL` 会返回空集，`NOT EXISTS` 不会，这两者优化器不能随便互换。所以「改写」的前提是语义一致，这也是为什么 `NOT IN` 往往拿不到好的执行计划——优化器不敢贸然改写成反连接。

## CTE 与执行顺序

`WITH` 子查询（CTE）在逻辑上等价于一个临时结果集，但它的物化行为因数据库而异：

| 数据库 | CTE 默认行为 | 备注 |
|---|---|---|
| PostgreSQL 12+ | 可能被内联（非递归且只引用一次） | 可用 `MATERIALIZED` 强制物化 |
| MySQL 8.0 | 通常被合并到外部查询 | 递归 CTE 必须物化 |
| SQLite | 通常物化 | 可用 `MATERIALIZED` 提示 |

PostgreSQL 12 之前 CTE 一律物化，这被当作「优化屏障」使用；12 之后默认内联，很多依赖这个特性的查询反而变慢了。迁移版本时这是个容易忽略的性能回归点，需要显式写 `WITH x AS MATERIALIZED (...)`。

```sql
-- PostgreSQL 12+：强制物化，避免被内联后重复计算
WITH recent AS MATERIALIZED (
  SELECT * FROM orders WHERE created_at >= '2026-10-01'
)
SELECT user_id, COUNT(*) FROM recent GROUP BY user_id;
```

递归 CTE 还有执行顺序上的要求：递归项必须引用自身，且不能包含聚合或窗口函数，因为它在逻辑上就是「反复执行直到没有新行」，这个循环语义无法与聚合的「分组后计算」兼容。

## 从逻辑顺序到真实执行

理解逻辑顺序之后，还需要知道优化器在哪些地方会「提前」或「推迟」执行，否则容易得出错误的性能结论：

| 优化 | 逻辑上本应在 | 实际可能被 | 影响 |
|---|---|---|---|
| 谓词下推 | `WHERE` 阶段 | 扫描时就过滤 | 减少中间结果，是好事 |
| 投影裁剪 | `SELECT` 阶段 | 只读需要的列 | 覆盖索引能否生效的关键 |
| 延迟物化 | `SELECT` 阶段 | `ORDER BY`/`LIMIT` 之后 | 分页查询少读数据 |
| 子查询展开 | 独立执行 | 合并成连接 | 可能改变行数估算 |
| 常量折叠 | 运行期 | 优化期 | 无副作用，纯收益 |

举个例子说明「投影裁剪」的重要性：`SELECT * FROM orders WHERE user_id = 100` 和 `SELECT id, amount FROM orders WHERE user_id = 100`，如果 `idx_user (user_id, id, amount)` 存在，后者是覆盖索引、不回表，前者不行。逻辑上两条语句都只是「取满足条件的行」，但执行路径完全不同。

## 参考资料

- PostgreSQL 文档：SELECT（执行顺序与语义）
- MySQL 8.0 Reference Manual：SELECT Statement
- 《SQL 基础教程》（第 2 版）
