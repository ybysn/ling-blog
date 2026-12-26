---
title: MySQL MVCC 与版本链
slug: mysql-mvcc-version-chain
date: 2026-10-27
description: InnoDB 通过隐藏字段、undo 版本链和 ReadView 实现多版本并发控制，讲清可见性判断、RC 与 RR 的差别，以及长事务的代价。
category: 数据库
tags: [MySQL, MVCC, 事务]
seeAlso: [transaction-isolation, mysql-redo-undo-binlog, mysql-locks, postgresql-mvcc-vacuum]
aliases: [MVCC, 版本链, Read View]
---

一条慢查询把整张表的写入全堵死，纯靠加锁的方案在这里撞到了天花板。InnoDB 选择让写操作留下旧版本、由读操作按自己的视野挑一个，读不加锁也能保证隔离。这篇从行上的隐藏字段与 undo 版本链讲起，拆开 ReadView 的四个字段与可见性判断，再看同一套规则配上不同生成时机如何分出 RC 与 RR，以及长事务为什么会让回溯越来越贵。

## 为什么需要 MVCC

同一行数据被多个事务同时读写，如果不加任何隔离，就会读到别人改了一半的数据。最直观的方案是加锁：读加共享锁、写加排他锁。但锁让读写互相阻塞，一个长查询就能把所有写入堵住，这在 OLTP 场景里不可接受。

InnoDB 的做法是 **MVCC**（Multi-Version Concurrency Control，多版本并发控制）：写操作不覆盖旧数据，而是生成一个新版本；读操作按照自己的「视野」挑一个合适的版本。于是读不加锁、读写互不阻塞，隔离性由「选择哪个版本」来保证。

> MVCC 只解决读-写之间的冲突。写-写冲突仍然要靠行锁和唯一约束检测，所以「有了 MVCC 就不需要锁」是个误解。

## 隐藏字段与版本链

InnoDB 的每行记录除了用户定义的列，还有三个隐藏字段：

| 隐藏字段 | 长度 | 作用 |
|---|---|---|
| `DB_TRX_ID` | 6 字节 | 最后一次修改这行的事务 ID |
| `DB_ROLL_PTR` | 7 字节 | 指向 undo log 中该行的上一个版本 |
| `DB_ROW_ID` | 6 字节 | 没有主键或唯一非空索引时自动生成的行 ID |

每次 `UPDATE` 都会在 undo log 里记一条旧值，并让当前行的 `DB_ROLL_PTR` 指向它；`DELETE` 则在记录上打删除标记。多个版本被回滚指针串成一条链表，也就是**版本链**：

```text
聚簇索引当前行 (trx 300) --ROLL_PTR--> undo 旧版本 (trx 200)
                                     --> undo 旧版本 (trx 150)
                                     --> undo 旧版本 (trx 100)  ← 链尾
```

链表头部永远是聚簇索引上的最新版本，尾部是这行最早的样子。要取某个历史版本，就沿链回溯，把 undo 里的旧值逐字段还原成一行。因此回溯成本正比于链长——「一个事务反复修改同一行」会让后续读取变慢，原因就在这里。

## ReadView 与可见性判断

有了版本链，还需要一套规则回答「这个版本对我可见吗」。这就是 ReadView，它在第一次快照读时创建，包含四个字段：

- `m_ids`：创建瞬间所有活跃（已开启未提交）事务 ID 的集合；
- `min_trx_id`：`m_ids` 中的最小值；
- `max_trx_id`：系统下一个将要分配的事务 ID；
- `creator_trx_id`：创建这个 ReadView 的事务自己的 ID。

判断某版本的 `trx_id` 是否可见，按顺序做判断：

| 条件 | 结论 | 原因 |
|---|---|---|
| `trx_id = creator_trx_id` | 可见 | 自己改的当然看得见 |
| `trx_id < min_trx_id` | 可见 | 创建 ReadView 之前已提交 |
| `trx_id >= max_trx_id` | 不可见 | 创建之后才开启的事务 |
| `trx_id` 在 `m_ids` 中 | 不可见 | 当时尚未提交 |
| 其余情况 | 可见 | 已在创建前提交 |

不可见时，沿 `DB_ROLL_PTR` 找上一个版本，重复上述判断，直到找到可见版本；如果走到链尾都不可见，说明这行对本事务等于不存在（`SELECT` 不返回它，`UPDATE` 则会基于最新版本重新计算）。

> MySQL 8.0 与 5.7 的可见性规则一致，差别多在实现细节：8.0 移除了 `information_schema.innodb_locks`，锁信息改查 `performance_schema.data_locks` 与 `data_lock_waits`；undo 表空间也从系统表空间独立成 `undo_001`、`undo_002` 文件。

## RC 与 RR：ReadView 的生成时机

同一套判断逻辑，配上不同的生成时机，就得到两种隔离级别：

| 隔离级别 | ReadView 生成时机 | 典型现象 |
|---|---|---|
| READ COMMITTED | 每条 `SELECT` 都新建 | 同一事务两次读结果可能不同（不可重复读） |
| REPEATABLE READ（默认） | 事务内第一次快照读时建，之后复用 | 同一事务内快照读结果保持一致 |

RR 之所以看起来像「事务级快照」，就是因为复用了同一个 ReadView。但要注意：RR 下只有**快照读**免于幻读，**当前读**（`SELECT ... FOR UPDATE`、`UPDATE`、`DELETE`）仍然读最新已提交的数据，此时靠 next-key lock（记录锁加间隙锁）阻止别的事务插入新行。

```sql
-- 会话 A：RR 下第一次快照读，创建 ReadView
START TRANSACTION;
SELECT balance FROM accounts WHERE id = 1;              -- 100

-- 会话 B
UPDATE accounts SET balance = 200 WHERE id = 1;
COMMIT;

-- 会话 A：复用 ReadView，快照读仍是旧值；当前读读最新值
SELECT balance FROM accounts WHERE id = 1;              -- 100
SELECT balance FROM accounts WHERE id = 1 FOR UPDATE;   -- 200
COMMIT;
```

RC 每条语句重建 ReadView，容易出现「同一事务两次读不一致」，但锁范围更小、并发冲突更少，不少互联网业务把隔离级别设为 RC 并配合 ROW 格式的 binlog。修改方式：`SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED;`（MySQL 8.0 语法），写入 `my.cnf` 时用 `transaction_isolation`。

## 长事务的代价

一个跑了两小时还没提交的事务，会同时带来几类问题：

1. **undo 无法回收**。purge 线程只能清理「对所有活跃 ReadView 都不可见」的 undo；只要还有一个老事务握着旧 ReadView，它之后的 undo 都得留着，undo 表空间持续膨胀。
2. **版本链变长**，回溯次数增加，快照读耗时上升。
3. **回滚极慢**。大事务回滚要按相反顺序重放 undo，耗时可能比执行还久。
4. **锁持有时间变长**，阻塞其他写入；主从复制下还会造成延迟尖刺。

定位长事务：

```sql
-- 当前活跃事务，按开始时间排序
SELECT trx_id, trx_state, trx_started, trx_mysql_thread_id, trx_rows_modified
FROM information_schema.innodb_trx
ORDER BY trx_started
LIMIT 10;

-- 查看历史链表长度等运行信息
SHOW ENGINE INNODB STATUS\G
```

`SHOW ENGINE INNODB STATUS` 输出里 `TRANSACTIONS` 段的 `History list length` 是最直观的指标，它持续增长说明 purge 已经落后；`trx_rows_modified` 则能看出哪个事务改了大量行。确认之后通常是 `KILL <trx_mysql_thread_id>;`，但要意识到回滚同样耗时，最好在低峰期操作。

## 常见误区

- **「RR 一定没有幻读」**：只在快照读下成立。当前读依赖间隙锁，如果 `SELECT ... FOR UPDATE` 的过滤条件没走索引，间隙锁会退化成锁住整张表的所有间隙，并发度骤降。
- **「MVCC 让读完全无锁」**：读的是快照、不加行锁，但访问页面时仍要拿 latch（页级短锁），也仍可能触发磁盘 IO。
- **「undo 只是给回滚用的」**：undo 同时承担回滚与 MVCC 两个职责，这正是它不能被提前清理的根本原因。
- **「隔离级别是会话属性」**：`SET SESSION` 只影响当前连接，连接池里拿到旧连接还是旧值；要全局生效需改 `my.cnf` 并重启。

## 工程上的取舍

MVCC 的设计不是「免费」的隔离。它把冲突检测从「读时阻塞」换成了「写时留痕」，代价是存储放大与清理负担：每行多出 13 字节隐藏字段，每次更新多一份 undo 记录，后台还要有一个 purge 线程持续搬运。这三项成本在写入密集的表上都会体现为磁盘增长和 CPU 占用，需要按业务量提前估算。

另一个权衡是隔离级别本身。RR 语义最贴近「事务」的直觉，但间隙锁会让并发写入在索引区间上排队，容易出现死锁；RC 放弃了可重复读，换来更小的锁范围、更少的死锁和更快的清理，是很多高并发系统的实际选择。切换之前要确认三件事：binlog 已用 ROW 格式、业务代码没有依赖「同一事务两次读到相同结果」、报表类查询接受同一事务内的读数变化。

如果业务需要更强的快照一致性，比如跨多张表的一次导出，可以显式开启一致性快照：`START TRANSACTION WITH CONSISTENT SNAPSHOT;`。它会在事务开始时立即创建 ReadView，而不是等到第一条 `SELECT`，避免事务开头先做了几次 `UPDATE` 再读、导致快照时点被推迟。

## 参考资料

- MySQL 8.0 Reference Manual：InnoDB Multi-Versioning
- MySQL 8.0 Reference Manual：Consistent Nonlocking Reads
- 《MySQL 技术内幕：InnoDB 存储引擎》（第 2 版），第 6 章 锁、第 7 章 事务
