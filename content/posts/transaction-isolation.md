---
title: 事务隔离级别与 MVCC：为什么可重复读还会幻读
slug: transaction-isolation
date: 2026-12-14
description: 四种隔离级别各自解决什么问题，InnoDB 的 MVCC 靠什么实现，以及为什么「可重复读」下仍然可能出现幻读。
category: 数据库
tags: [MySQL, 事务, MVCC]
---

标准文档承认「可重复读」这个档位仍会幻读，可 MySQL 偏偏把它设成默认，还宣称靠多版本机制把问题压住了——这两句话怎么同时成立，是不少人绕不过去的疑问。文章先把三类并发异常按「内容变了」与「行数变了」分开，再顺着行上的隐藏字段、回滚日志与读视图，把一份一致快照是怎么被造出来的讲明白，最后交代那些仍会看到新行的边界情形，以及为什么切换级别前必须先看日志格式。

## 并发事务会带来什么问题

先把脏读、不可重复读、幻读三件事分清楚，它们是三种不同的「读到了不该读到的东西」：

- **脏读（dirty read）**：读到了另一个事务**未提交**的修改。对方一回滚，你读到的就是垃圾数据。
- **不可重复读（non-repeatable read）**：同一事务内两次读同一行，结果不一样，因为中间被别的事务 `UPDATE` 并提交了。
- **幻读（phantom read）**：同一事务内两次执行同一个范围查询，**行数**变了，因为中间被别的事务 `INSERT` 了。

前两者针对「同一行的内容变了」，幻读针对「结果集里多了/少了行」。

SQL 标准定义了四种隔离级别，语义上依次增强：

| 隔离级别 | 脏读 | 不可重复读 | 幻读 |
|---|---|---|---|
| READ UNCOMMITTED | 可能 | 可能 | 可能 |
| READ COMMITTED | 避免 | 可能 | 可能 |
| REPEATABLE READ | 避免 | 避免 | 标准说「可能」 |
| SERIALIZABLE | 避免 | 避免 | 避免 |

MySQL 默认是 `REPEATABLE READ`，但标准里它「可能幻读」。这就是本文要解释的那个矛盾点。

## 查看和设置隔离级别

```sql
-- 查看当前会话与全局隔离级别
SELECT @@transaction_isolation;
SELECT @@global.transaction_isolation;

-- 会话级设置
SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED;

-- 只对下一个事务生效
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
```

MySQL 5.7 及以前变量名是 `tx_isolation`，8.0 改成了 `transaction_isolation`。在 `my.cnf` 里写 `transaction-isolation = READ-COMMITTED` 是全局生效的做法。

## MVCC：不加锁也能读到一致快照

InnoDB 的可重复读和读已提交都靠 **MVCC（多版本并发控制）** 实现。核心是三样东西：

1. **隐藏字段**：每行记录额外存 `DB_TRX_ID`（最后一次修改该行的事务 ID）、`DB_ROLL_PTR`（指向 undo log 的回滚指针）、`DB_ROW_ID`（没有主键时用的行号）。
2. **undo log**：每次修改前的旧版本都记在 undo log 里，形成一条版本链。`DB_ROLL_PTR` 就是链指针。
3. **ReadView**：一致性读时生成的一个「可见性快照」，用来判断版本链上哪个版本对我可见。

ReadView 里有四个关键值：

- `m_ids`：生成 ReadView 时，当前活跃（未提交）的事务 ID 集合；
- `min_trx_id`：`m_ids` 中的最小值；
- `max_trx_id`：下一个将被分配的事务 ID，即 `m_ids` 最大值 + 1；
- `creator_trx_id`：创建这个 ReadView 的事务自己。

## 可见性判断规则

拿到版本链上某个版本的 `trx_id`，按下面顺序判断：

| 条件 | 结论 |
|---|---|
| `trx_id == creator_trx_id` | 自己改的，可见 |
| `trx_id < min_trx_id` | 生成 ReadView 前已提交，可见 |
| `trx_id >= max_trx_id` | ReadView 之后才开启的事务，不可见 |
| `trx_id` 在 `m_ids` 中 | 当时还没提交，不可见 |
| 其他 | 已提交，可见 |

不可见就顺着 `DB_ROLL_PTR` 往 undo log 里找更旧的版本，直到找到可见的那个。如果一直找不到（说明这行是本事务之后才插入的），就返回「不存在」——这正是范围查询不出现新行的原因。

**RC 与 RR 的唯一差别就在 ReadView 的生成时机**：

- `READ COMMITTED`：**每条 SELECT 都重新生成** ReadView，所以能看到别人新提交的数据；
- `REPEATABLE READ`：**事务内第一次 SELECT 时生成**，之后复用同一个，所以整个事务看到的是同一份快照。

## 为什么 RR 下还有幻读

关键点：MVCC 只解决**快照读**（普通 `SELECT`）。**当前读**（`SELECT ... FOR UPDATE`、`SELECT ... LOCK IN SHARE MODE`、`UPDATE`、`DELETE`）必须读最新版本，并且要加锁，它绕过 ReadView。

于是有两种不同的「幻读」：

**场景一：快照读 + 当前读混用**

```sql
-- 会话 A
BEGIN;
SELECT COUNT(*) FROM t WHERE id > 10;   -- 快照读，返回 5，ReadView 已固定
-- 此时会话 B 插入了一条 id=100 并提交

SELECT COUNT(*) FROM t WHERE id > 10;   -- 还是 5，MVCC 保证
UPDATE t SET flag = 1 WHERE id > 10;    -- 当前读，能看到 id=100 这一行，并把它改了！
SELECT COUNT(*) FROM t WHERE id > 10;   -- 还是 5（快照没变），但 flag 已经被改过
```

第三次 `SELECT` 依然返回 5，可是 `flag` 的修改已经落到了那条「看不见」的行上。这就是著名的「读到旧值、改到新行」。**严格来说这不算标准意义的幻读，但业务上很容易踩坑**。

**场景二：当前读之间的幻读**

```sql
-- 会话 A
BEGIN;
SELECT * FROM t WHERE id > 10 FOR UPDATE;   -- 锁住 id>10 的范围
-- 会话 B 尝试 INSERT id=100，会被间隙锁阻塞
```

在 RR 下，`SELECT ... FOR UPDATE` 会给扫描到的索引区间加**间隙锁**（next-key lock），阻塞区间内的插入，所以当前读之间不会出现幻读。这也是为什么 InnoDB 的 RR 被说成「解决了幻读」——它用的是**锁**，不是 MVCC。

所以准确的说法是：

- MVCC 保证了**快照读**的可重复性；
- 间隙锁保证了**当前读**不出现新行；
- 两者混用时仍会有「改到了看不见的行」这种别扭现象。

## SERIALIZABLE 是怎么做的

`SERIALIZABLE` 下，普通 `SELECT` 也会被隐式升级为 `SELECT ... LOCK IN SHARE MODE`，加共享锁。读加共享锁、写加排他锁，读读不冲突、读写冲突，效果等价于串行执行。并发度极低，除了对一致性要求极高的场景一般不用。

## 实践建议

- **绝大多数业务用 `READ COMMITTED`**。RC 没有间隙锁（除唯一键冲突和外键检查），死锁概率明显低于 RR，很多大厂直接改 RC。代价是同一事务内两次读可能不一致，需要在业务层接受。
- **需要「事务内多次读结果一致」时用 RR**，但要注意别在同一个事务里混用快照读和当前读做判断。
- **别用 `SELECT COUNT(*)` 做并发校验**：无论哪个级别，`COUNT` 之后到 `INSERT` 之间都可能被插入。要防重复，用唯一索引，别靠「先查后插」。
- **监控长事务**：长事务会撑大 undo 链，让 MVCC 的版本链越来越长，查询变慢、purge 线程压力大。用 `information_schema.innodb_trx` 看 `trx_started` 和 `trx_rows_modified`。

```sql
SELECT trx_id, trx_state, trx_started,
       TIMESTAMPDIFF(SECOND, trx_started, NOW()) AS duration_s,
       trx_rows_modified, trx_query
FROM information_schema.innodb_trx
ORDER BY duration_s DESC
LIMIT 10;
```

## 改隔离级别之前要确认的两件事

**第一，binlog 格式。** MySQL 5.1 之后有三种 binlog 格式：`STATEMENT`（记 SQL）、`ROW`（记行变化）、`MIXED`。在 `READ COMMITTED` 下用 `STATEMENT` 格式会出问题：主库上语句执行顺序和从库重放顺序可能不一致，导致主从不一致（典型是 `UPDATE ... WHERE` 用了 `LIMIT` 或依赖当前读的语句）。所以**改 RC 之前必须把 `binlog_format` 设成 `ROW`**，这也是很多公司上线 RC 时的标准前置条件。

```sql
SHOW VARIABLES LIKE 'binlog_format';
SET GLOBAL binlog_format = 'ROW';
```

MySQL 8.0 默认就是 `ROW`，5.7 及以前默认 `STATEMENT`，迁移时要检查。

**第二，间隙锁依赖。** RC 下基本不用间隙锁（只有唯一键冲突检查和外键约束检查会用到），这既降低了死锁概率，也意味着**别指望 RC 能防幻读**。如果你的业务逻辑依赖「`SELECT ... FOR UPDATE` 锁住一个范围」，切到 RC 之后这个保证就没了，必须重新评估。

## 一个用 MVCC 解释不了的例子

很多人以为「RR 下事务 A 看到的数据不会变」，这话只在**同一个 ReadView 内**成立。下面这个例子能看出边界在哪：

```sql
-- 会话 A
BEGIN;                                          -- 注意：BEGIN 本身不生成 ReadView
SELECT * FROM t WHERE id = 1;                   -- 这里才生成 ReadView，返回 v=10

-- 会话 B（先提交）
BEGIN;
UPDATE t SET v = 20 WHERE id = 1;
COMMIT;

-- 会话 A
SELECT * FROM t WHERE id = 1;                   -- 还是 v=10，ReadView 复用
COMMIT;
BEGIN;                                          -- 新事务
SELECT * FROM t WHERE id = 1;                   -- v=20，新 ReadView
```

注意注释里那句：**`BEGIN` 不生成 ReadView，第一次 `SELECT` 才生成**。所以如果事务开始得早、第一次读得晚，看到的其实是「第一次读那一刻」的快照，而不是「事务开始那一刻」。这会影响「先开事务、中间做一堆事情、最后才读」的写法，容易误以为读到的是事务起点的数据。

顺带说一句，`START TRANSACTION WITH CONSISTENT SNAPSHOT` 会在开启事务时就生成 ReadView，适合需要「事务起点快照」的场景。

## 参考资料

- MySQL 8.0 Reference Manual：InnoDB Multi-Versioning
- MySQL 8.0 Reference Manual：Transaction Isolation Levels
- 《MySQL 技术内幕：InnoDB 存储引擎》第 6 章 · 锁
- 《高性能 MySQL》第 1 章 · MySQL 架构与历史
