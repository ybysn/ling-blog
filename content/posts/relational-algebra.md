---
title: 关系代数与查询优化
slug: relational-algebra
date: 2026-08-12
description: 用关系代数理解 SQL 的语义骨架，看懂选择下推、连接顺序与代价估算的优化原理。
category: 数据库
tags: [关系代数, 查询优化, SQL]
---

一条 SELECT 能被优化器改写多少次，取决于背后那套代数规则允许到什么程度——选择能不能提前、连接能不能换序，都要在等价变换里找依据。关系代数给了 SQL 一个可验证的语义骨架。以下把八种基础运算与 SQL 子句一一对照，讲清等价规则凭什么允许改写，怎样借 EXPLAIN 读出优化器的判断，以及统计信息失真时优化器无能为力的那些地方。

## SQL 背后的数学

SQL 是声明式语言：只说要什么，不说怎么拿。能这样设计，是因为 Codd 在 1970 年给关系模型配了一套运算体系——**关系代数**。每种 SQL 查询都能翻译成一组代数运算的组合，而"怎么拿"就是在等价变换里挑执行代价最低的一个。

关系（relation）在数学上是笛卡尔积的子集，在数据库里就是一张带类型的表。关键性质是**关系是无序集合**，且每个元组（行）按属性（列）名引用。这套模型有个经常被忽略的推论：SQL 不保证结果顺序（没有 ORDER BY 时）、重复行在纯集合语义下不存在——SQL 实现的是包（multiset）语义，这是与纯关系代数的第一个偏差，也是 UNION 与 UNION ALL 性能差异的根源。

基础运算就八个，够表达全部 SELECT 语句：

| 运算 | 符号 | SQL 对应 | 语义 |
|---|---|---|---|
| 选择 | σ | WHERE | 按条件过滤行 |
| 投影 | π | SELECT 列 | 只保留部分属性 |
| 并 | ∪ | UNION | 集合并 |
| 差 | − | EXCEPT | 集合差 |
| 笛卡尔积 | × | FROM A, B | 全部组合 |
| 连接 | ⋈ | JOIN | 带条件的组合（可由积+选择推导） |
| 重命名 | ρ | AS | 改属性名 |
| 分组聚合 | γ | GROUP BY | 按组汇总（后来补充） |

一个对照例子，把 SQL 和代数表达式摆在一起：

```sql
-- 找上海用户在 2025 年下过单的商品名
SELECT DISTINCT p.name
FROM users u
JOIN orders o ON o.user_id = u.id
JOIN products p ON p.id = o.product_id
WHERE u.city = '上海' AND o.created_at >= '2025-01-01';
```

对应的代数表达式：

```text
π_name( p ⋈ (σ_city='上海' ∧ created_at>='2025-01-01'(u ⋈ o)) )
```

## 等价变换：优化的合法性来源

查询优化器的一切手段都建立在一组**等价规则**上：变换前后结果不变，但执行代价可能天差地别。几条最常用的：

**选择下推（σ 下推）**。σ 条件越早执行，中间结果越小：

```text
σ_city='上海'(u ⋈ o)  ≡  σ_city='上海'(u) ⋈ o
```

先过滤上海用户（比如 100 万行剩 1 万行）再连接，和先做百万级连接再过滤，代价差几个数量级。这就是为什么优化器总在找条件下推的机会，也是写 SQL 时"过滤条件写进子查询/JOIN ON 而不是外层"有时更快的原因——不过现代优化器大多能自动做，手写反而降低可读性。

**投影裁剪（π 下推）**。只需要三列就别把三十列带进管道，列存数据库对这一点尤其敏感。

**连接结合律**。(A ⋈ B) ⋈ C ≡ A ⋈ (B ⋈ C)。三个表连接有 3 种顺序，n 个表有 (2(n-1))!/(n-1)! 种（卡特兰数级别爆炸），10 个表就有 176 亿种——优化器不能穷举，只能动态规划（小规模）或贪心/遗传算法（大规模）。

**谓词传递**。`u.id = o.user_id AND o.user_id = 5` 可以推导出 `u.id = 5`，把常量顺着连接条件传染下去。

```text
-- 用 EXPLAIN 验证谓词下推
EXPLAIN SELECT p.name
FROM products p
JOIN orders o ON p.id = o.product_id
WHERE p.merchant = 'X' AND o.amount > 100;
```

PostgreSQL 的 EXPLAIN 输出里，Filter 节点出现在 Join 节点下方（先过滤后连接），就说明下推成功了；出现在 Join 上方则说明优化器没推动，可能是条件里有不确定函数（如随机数、时区相关表达式）挡了路。

## 执行计划与代价模型

优化器的输出是**执行计划**：一棵算子树。同样一句 JOIN，物理算子有三种典型选择：

| 算法 | 适用场景 | 代价特征 |
|---|---|---|
| Nested Loop Join | 任一侧小（可全放内存） | 外层每行扫内层，小表驱动 |
| Hash Join | 等值连接、两侧都大 | 建哈希表一次，探测一侧一次，怕内存不足 |
| Sort-Merge Join | 输入已按连接键有序，或需排序 | 两侧各排序一次后归并 |

选哪个由**代价模型**决定：统计信息（表的行数、每列的 distinct 值数、数据分布直方图）估算各步的中间结果集大小，乘以单位代价（CPU、IO、网络）。整个优化是"枚举等价计划 + 估代价 + 取最小"的过程。

这套机制的软肋是**统计信息过期**。大表批量导入后没跑 ANALYZE，优化器以为表还是一万行，选了 Nested Loop，实际一亿行，查询从毫秒变小时。生产事故里"昨天还好好的，今天突然慢了"，相当一部分是数据量跨过统计阈值、计划翻转。PostgreSQL 的 autoanalyze、MySQL 的 information_schema 统计更新机制都要关注，必要时强制执行。

代价估算的另一大坑是**相关性列**。`WHERE city='上海' AND district='浦东'` 两列各自选择性都假设独立，估算出来的行数比实际少几个零，选错连接顺序。PostgreSQL 的扩展统计（CREATE STATISTICS ... ON city, district）就是为这个准备的。

## 用 EXPLAIN 读优化器的决策

```text
-- PostgreSQL 示例输出
EXPLAIN ANALYZE SELECT u.name, count(*)
FROM users u JOIN orders o ON o.user_id = u.id
WHERE u.city = '上海'
GROUP BY u.name;

Hash Join  (cost=12.50..2384.10 rows=9500 width=21)
          (actual time=0.48..31.72 rows=9123 loops=1)
  ->  Seq Scan on users u  (rows=10000)
        Filter: (city = '上海'::text)
        Rows Removed by Filter: 990000
  ->  Hash  (rows=450000)
        ->  Seq Scan on orders o  (rows=450000)
```

读法：cost 的两个数字是启动代价和总代价（无单位，相对值）；rows 是估算行数，actual 是真实值——**两者差距大就是统计信息问题的直接证据**（本例估算 9500 vs 实际 9123，还算准）。ANALYZE 关键字让计划真正执行一遍并报告实际耗时，排查计划问题必用，但生产上对 UPDATE/DELETE 加 ANALYZE 要小心，会真的执行。

几条读计划的经验法则：

- 估算行数与实际行数差一个数量级以上，先修统计信息（ANALYZE），再谈别的。
- 循环嵌套里内层行数很大（loops 高且内层非 Index Scan），通常是灾难现场。
- Filter 从多少行里删掉多少行（Rows Removed），删得越多越说明过滤该早点做或该有索引。

## 优化器做不了的事

优化器很聪明，但边界清晰：

**相关子查询可能展开不了**。IN 子查询关联外层列时，部分场景优化器无法去关联化，退化成外层每行执行一次子查询。改成 EXISTS 或 JOIN 语义不变（注意 NULL 语义差异：NOT IN 遇 NULL 会让整个查询返回空），表现可能天差地别。

**函数包住索引列，索引失效**。`WHERE date(created_at) = '2025-01-01'` 对列套函数只能全表扫；改写成范围条件 `created_at >= '2025-01-01' AND created_at < '2025-01-02'` 才能走索引。等价改写是优化器做不了的（函数语义黑盒），只能人做。

**优化开关的版本差异**。数据库版本升级后计划翻转的事故不少见，MySQL 8.0 砍掉查询缓存、PostgreSQL 各版本代价参数调整都会改变选择。重要查询用 EXPLAIN 留档基线，比事后翻慢日志省事。

归根结底：SQL 写的是代数（要什么），优化器选的是物理计划（怎么拿），两者之间的翻译质量取决于统计信息的新鲜度。写 SQL 时把语义写清楚，把函数包列、隐式类型转换这类优化器救不了的写法避开，剩下交给 EXPLAIN 验证。

## 参考资料

- E. F. Codd · A Relational Model of Data for Large Shared Data Banks (CACM, 1970)
- 《数据库系统概念》· Silberschatz, Korth, Sudarshan，第 6 章（关系代数）与第 16 章（查询处理）
- PostgreSQL 官方文档 · EXPLAIN 与 Planner/Optimizer 章节
- 《数据库系统实现》· Garcia-Molina 等，第 7 章查询编译
