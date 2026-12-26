---
title: MySQL 锁机制：行锁、间隙锁与死锁排查
slug: mysql-locks
date: 2026-11-30
description: InnoDB 的锁粒度到底有多细？记录锁、间隙锁、临键锁和意向锁分别锁什么，以及线上死锁怎么定位与规避。
category: 数据库
tags: [MySQL, 锁, 并发]
---

一条没有走索引的 WHERE，会让 InnoDB 把扫过的记录全锁上，效果接近锁表——行锁落在索引上，而不是落在抽象的行上，这一句能解释后面所有现象。间隙锁彼此并不互斥，真正和它冲突的是插入意向锁，两个事务各持一段间隙再各自插入，死锁就出现了。三类行锁各自锁住什么、加锁形态由哪些变量决定，以及线上死锁怎么定位与规避，都要从这句话往下推。

## 锁的粒度：从表锁到行锁

InnoDB 支持行级锁，但**行锁是加在索引上的**，不是加在「行」这个抽象概念上。这一点决定了后面所有的行为：如果 `WHERE` 条件没走索引，InnoDB 只能锁住它扫描到的所有记录，效果等同于锁表。

按粒度分：

| 锁 | 说明 |
|---|---|
| 表级 S/X 锁 | `LOCK TABLES ... READ/WRITE` 手动加，或 DDL 时自动加 |
| 意向锁 IS/IX | 表级，表示「事务打算在某些行上加 S/X 锁」 |
| 记录锁 Record Lock | 锁住索引中的一条记录 |
| 间隙锁 Gap Lock | 锁住索引记录之间的开区间，阻止插入 |
| 临键锁 Next-Key Lock | 记录锁 + 间隙锁，锁住左开右闭区间 |
| 插入意向锁 | 插入前对间隙加的特殊意向锁，与间隙锁冲突 |

**意向锁的作用是加速表锁判断**：如果没有意向锁，加表锁时得逐行检查有没有行锁；有了意向锁，只要看表上有没有 IX/IS 就知道。

## 三种行锁的图示

假设 `id` 是主键，表里有 `id = 5, 10, 15`：

```
(-∞, 5)   5   (5, 10)   10   (10, 15)   15   (15, +∞)
  间隙     记录   间隙      记录    间隙      记录   间隙
```

- **记录锁**：`WHERE id = 10 FOR UPDATE`，只锁 `id=10` 这一条。
- **间隙锁**：`WHERE id = 12 FOR UPDATE`，没有 12 这条记录，于是锁住 `(10, 15)` 这个间隙，任何 `10 < id < 15` 的插入都会被阻塞。
- **临键锁**：`WHERE id > 10 FOR UPDATE`，锁 `(10, 15]`、`(15, +∞)` 等，是 RR 级别下范围查询的默认行为。

**间隙锁之间不冲突**，只与插入意向锁冲突。所以两个事务可以同时持有 `(10,15)` 的间隙锁，然后各自往里插数据，双双被对方阻塞——这是死锁的常见来源。

## 加锁行为由什么决定

三个变量共同决定锁的形态：**隔离级别**、**索引类型（唯一/普通）**、**查询是等值还是范围**。

```sql
-- 情况 1：唯一索引等值命中，退化为记录锁
SELECT * FROM t WHERE id = 10 FOR UPDATE;         -- 只锁 id=10 的记录锁

-- 情况 2：唯一索引等值未命中，退化为间隙锁
SELECT * FROM t WHERE id = 12 FOR UPDATE;         -- 锁 (10, 15) 间隙锁

-- 情况 3：普通索引等值命中，记录锁 + 前后间隙
-- 假设 idx_a 上 a=10 有两条记录
SELECT * FROM t WHERE a = 10 FOR UPDATE;          -- 临键锁 + 间隙锁

-- 情况 4：范围查询，临键锁
SELECT * FROM t WHERE id >= 10 AND id < 15 FOR UPDATE;
```

记住两条经验：

1. **唯一索引等值命中 → 记录锁；未命中 → 间隙锁**。
2. **普通索引（非唯一）等值查询 → 需要额外锁住两侧间隙**，因为它不能靠唯一性保证没有重复值。

还有一个容易被忽略的点：**无索引的 `UPDATE`/`DELETE` 会锁住全表所有记录**，因为它要扫描聚簇索引全部记录。

## 快照读和当前读

- 普通 `SELECT` 是**快照读**，走 MVCC，不加锁。
- `SELECT ... FOR UPDATE`（排他锁）、`SELECT ... FOR SHARE`（共享锁，8.0 语法，等价于旧版 `LOCK IN SHARE MODE`）、`UPDATE`、`DELETE` 是**当前读**，加锁。

MySQL 8.0 新增 `SELECT ... FOR UPDATE NOWAIT`（拿不到锁立刻报错）和 `FOR UPDATE SKIP LOCKED`（跳过被锁的行）。`SKIP LOCKED` 在「多消费者抢任务队列」的场景非常好用：

```sql
BEGIN;
SELECT id FROM jobs
WHERE status = 'pending'
ORDER BY id
LIMIT 1
FOR UPDATE SKIP LOCKED;
-- 多个 worker 并发执行时不会互相阻塞，各自拿到不同的任务
```

## 死锁：怎么发生的

死锁需要两个事务各自持有对方想要的锁并互相等待。典型例子：

```sql
-- 事务 A
BEGIN;
UPDATE t SET v = 1 WHERE id = 1;   -- 持有 id=1
-- 事务 B
BEGIN;
UPDATE t SET v = 2 WHERE id = 2;   -- 持有 id=2
-- 事务 A
UPDATE t SET v = 1 WHERE id = 2;   -- 等 B
-- 事务 B
UPDATE t SET v = 2 WHERE id = 1;   -- 等 A → 死锁
```

InnoDB 有**死锁检测**（`innodb_deadlock_detect`，默认开），发现环路后回滚代价较小的事务，报 `ERROR 1213 (40001): Deadlock found when trying to get lock`。

死锁检测本身要遍历等待图，热点行并发高时开销很大。极端情况下可以关掉检测、依赖 `innodb_lock_wait_timeout`（默认 50 秒）兜底，但这只是把「检测」换成「等待超时」，通常不是好选择。

## 排查命令

```sql
-- 最近一次死锁的完整信息（MySQL 8.0 默认开启）
SHOW ENGINE INNODB STATUS\G
-- 输出里看 LATEST DETECTED DEADLOCK 段落

-- 查看当前锁等待
SELECT * FROM performance_schema.data_locks\G
SELECT * FROM performance_schema.data_lock_waits\G

-- 查看当前事务
SELECT trx_id, trx_state, trx_started, trx_mysql_thread_id, trx_query
FROM information_schema.innodb_trx;

-- 查看锁等待超时时间
SHOW VARIABLES LIKE 'innodb_lock_wait_timeout';
```

`SHOW ENGINE INNODB STATUS` 里的死锁段落会给出两个事务各自的 SQL、持有和等待的锁、以及最终被回滚的事务。如果线上死锁频繁，建议打开 `innodb_print_all_deadlocks = ON`，把每次死锁都写进错误日志，方便统计。

`performance_schema.data_locks` 的 `LOCK_TYPE` 列区分 `TABLE` 和 `RECORD`，`LOCK_MODE` 列能看到 `X`、`S`、`X,GAP`、`X,REC_NOT_GAP` 这些标记，是判断「到底加了间隙锁还是记录锁」最直接的证据。

## 减少死锁的几条经验

1. **统一加锁顺序**。批量更新时先按主键排序再更新，让所有事务以相同顺序拿锁，环路就无法形成。
2. **缩短事务**。把校验、远程调用、`SELECT` 统计都挪到事务外，事务里只留必要的写。
3. **走索引**。确保 `UPDATE`/`DELETE` 的 `WHERE` 走索引，避免退化成锁全表。
4. **降低隔离级别到 RC**。RC 下基本不用间隙锁，能消掉一大类由间隙锁引发的死锁。代价是同一事务内两次读可能不一致，需要评估。
5. **批量拆小**。`UPDATE ... WHERE id IN (...)` 一次几千个 id 会持有大量锁，拆成几百一批更稳。
6. **失败重试**。`1213` 和 `1205`（锁等待超时）都应该是可重试错误，在应用层捕获后随机退避重试。

## 一个常见的误解

「`SELECT ... FOR UPDATE` 会锁住整个表」——只在没走索引时成立。反过来说，「`SELECT ... FOR UPDATE` 走了索引就一定只锁一行」——在 RR 下也不对，普通索引会带间隙锁。**判断锁范围唯一可靠的方法是看 `data_locks`，而不是猜。**

## 线上排查的完整流程

拿到一条死锁告警时，按这个顺序看，基本能在十分钟内定位：

**第一步：看 `SHOW ENGINE INNODB STATUS` 的 `LATEST DETECTED DEADLOCK` 段落。**

```
LATEST DETECTED DEADLOCK
------------------------
*** (1) TRANSACTION:
TRANSACTION 42139, ACTIVE 0 sec starting index read
mysql tables in use 1, locked 1
LOCK WAIT 3 lock struct(s), heap size 1136
MySQL thread id 12, OS thread handle 1231454, query id 88 localhost root updating
UPDATE t SET v = 1 WHERE id = 2
*** (1) HOLDS THE LOCK(S):
RECORD LOCKS space id 26 page no 4 n bits 72 index PRIMARY
Record lock, heap no 3 PHYSICAL RECORD: n_fields 4; compact format
 0: len 4; hex 80000001; asc ;;

*** (2) TRANSACTION:
TRANSACTION 42138, ACTIVE 0 sec starting index read
UPDATE t SET v = 2 WHERE id = 1
*** (2) HOLDS THE LOCK(S):
 0: len 4; hex 80000002; asc ;;
```

重点看三样：两个事务**各自的完整 SQL 序列**（不止当前这条，往前翻）、**HOLDS THE LOCK(S)** 和 **WAITING FOR THIS LOCK TO BE GRANTED** 里的 `hex` 值（`80000001` 就是主键值 1，`hex` 是 `id` 的二进制表示）、以及最后那句 `WE ROLL BACK TRANSACTION (1)`——说明 InnoDB 选择回滚事务 1。

**第二步：确认加锁顺序。** 上面例子很典型：事务 1 先拿 `id=1` 再要 `id=2`，事务 2 先拿 `id=2` 再要 `id=1`，顺序相反。解决办法就是在应用层**把批量 id 排序后再更新**。

**第三步：如果 SQL 里看不出顺序问题，就看是不是间隙锁。** 两个事务都在 `WAITING FOR THIS LOCK` 里等着 `insert intention`，说明是间隙锁互斥导致的插入死锁，这类问题在 RR 下尤其常见，改 RC 就能消掉。

**第四步：确认不是业务重试引起的。** 有些框架（尤其是带了自动重试的 ORM）会在死锁后立即重试，重试又失败，形成「抖动」。日志里会出现短时间内同一个 SQL 反复报 1213，这时要考虑加退避而不是马上重试。

## 一个真实会踩的坑：`INSERT ... ON DUPLICATE KEY UPDATE`

这个语法在并发下比看起来更危险，因为它会同时申请「插入意向锁」和「共享锁」。当多个事务同时对同一个唯一键做 `INSERT ... ON DUPLICATE KEY UPDATE`，很容易出现三个以上事务互相等待的死锁，而且 `SHOW ENGINE INNODB STATUS` 里能看到 `lock_mode X insert intention` 和 `lock_mode S` 同时出现。

规避方式：

- 改成「先 `SELECT` 再决定 `INSERT` 还是 `UPDATE`」，虽然多一次查询，但锁更可控；
- 或者直接用 `INSERT IGNORE` 加一次 `UPDATE`，把锁范围拆开；
- 如果业务允许，把唯一键冲突的检查放到应用层用缓存/分布式锁挡一层。

## 锁相关的常用状态变量

```sql
SHOW STATUS LIKE 'Innodb_row_lock%';
-- Innodb_row_lock_current_waits   当前等待行锁的数量
-- Innodb_row_lock_time            累计等待时间（毫秒）
-- Innodb_row_lock_time_avg        平均等待时间
-- Innodb_row_lock_time_max        最长一次等待
-- Innodb_row_lock_waits           累计等待次数
```

`Innodb_row_lock_waits` 持续增长而 `time_avg` 很小，说明锁冲突频繁但都不严重，通常是并发热点；`time_avg` 很大则说明有事务长时间持锁，要查长事务。

## 参考资料

- MySQL 8.0 Reference Manual：InnoDB Locking
- MySQL 8.0 Reference Manual：Deadlocks in InnoDB
- MySQL 8.0 Reference Manual：Performance Schema data_locks Table
- 《MySQL 技术内幕：InnoDB 存储引擎》第 6 章 · 锁
