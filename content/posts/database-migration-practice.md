---
title: 数据库迁移实践：不停机改表
slug: database-migration-practice
date: 2026-10-16
description: 以 MySQL 为例讲清在线 DDL 的锁机制，给出加字段、改类型、拆表的标准迁移步骤，以及回滚与数据校验的做法。
category: 工程实践
tags: [数据库迁移, 发布, 实践]
---

一条「加个字段」的 DDL 让全站故障，原因很少是 SQL 写错了。真正的难点是 schema 变更与正在跑的旧代码之间那段无法消除的时间差，以及元数据锁被长事务堵住后排在后面的一长串查询。这篇以 MySQL 为例拆开在线 DDL 的锁机制，给出加字段、改类型、重命名、拆大表的完整迁移步骤，也交代回滚与数据校验该怎么做，让变更能和发布节奏配合起来。

## 为什么改表会停服

数据库迁移的难点不在于「写 SQL」，而在于**表结构变更与正在运行的旧代码之间存在时间差**。部署不是原子的：新代码可能先起一部分实例，旧实例还在跑；回滚时也可能出现新旧版本共存。因此任何 schema 变更都要能同时兼容新旧两个版本的代码。

另一个难点是锁。改表通常需要获取元数据锁（MDL），如果此时有长事务在读写这张表，DDL 会等待 MDL，而后继的所有查询又排在 DDL 后面等待，几秒钟就能把连接池打满。这就是很多「只是加一个字段」导致全站故障的原因。

MySQL 8.0 的 `ALGORITHM=INSTANT` 让部分 DDL 变成纯元数据操作：

| 操作 | 8.0 INSTANT | 是否需要重建表 | 备注 |
|---|---|---|---|
| 末尾加列 | 支持 | 否 | 8.0.29+ 支持任意位置加列 |
| 加索引 | 不支持 | 否（INPLACE） | 仍会扫描并构建索引 |
| 改列类型 | 不支持 | 是 | 需 INPLACE 或 COPY |
| 删列 | 支持 | 否 | 元数据标记删除 |
| 加外键 | 不支持 | 视情况 | 会加锁，需谨慎 |
| 改表名 | 支持 | 否 | 应用侧需同步改 |

`INSTANT` 也不是完全无代价：它只是避免重建表，仍需要短暂的 MDL 排他锁。因此即便是加字段，也要设置锁等待超时，让 DDL 快速失败而不是阻塞业务。

> 迁移的第一原则是「先让新旧代码与新旧结构共存，再切换，最后清理」。任何要求「改表与发代码同时完成」的方案，都不可停机上线的场景里不成立。

## 加字段的标准步骤

看似最简单的加字段，在不停机前提下也有明确顺序。

```sql
-- 1) 先加一个允许 NULL 的列（INSTANT，几乎无开销）
ALTER TABLE orders
  ADD COLUMN currency VARCHAR(3) NULL,
  ALGORITHM=INSTANT, LOCK=NONE;

-- 2) 代码上线：写入时同时写 currency，读取时容忍 NULL（回退到默认 CNY）
-- 3) 分批回填历史数据，每批限制行数，避免长事务
UPDATE orders
   SET currency = 'CNY'
 WHERE currency IS NULL
   AND id BETWEEN 1000000 AND 1049999;

-- 4) 确认无 NULL 后，再加约束（8.0 中收紧约束需要重建表或加 CHECK）
ALTER TABLE orders
  MODIFY COLUMN currency VARCHAR(3) NOT NULL DEFAULT 'CNY',
  ALGORITHM=INPLACE, LOCK=NONE;
```

关键点有几处：

**先加可空列，后加非空约束。** 直接在非空列上加 `NOT NULL` 需要给已有行填默认值，这在 8.0 中会触发重建或至少一次全表更新。分两步做，每一步都短暂且可中断。

**回填要分批。** 一条 `UPDATE` 改一千万行会生成巨大的 undo、撑爆 binlog、长时间持有行锁。分批更新每批几千到几万行，批间休眠，观察复制延迟。

**回填期间代码要双写。** 否则新写入的行没有 `currency`，回填完成后仍有空洞。

## 改类型与重命名的风险

改列类型是最危险的一类操作，因为它几乎总是需要重建表，且可能改变数据。

**隐式截断。** `VARCHAR(50)` 改成 `VARCHAR(20)` 时，超长数据会被截断或报错（取决于 `sql_mode`）。改之前必须检查 `SELECT MAX(CHAR_LENGTH(col))`。

**类型转换丢精度。** `DOUBLE` 改 `DECIMAL` 时，浮点误差会被固化。金额字段应当从一开始就用 `DECIMAL` 或整数分。

**字符集转换。** `utf8` 改 `utf8mb4` 在大表上会重建整表，且 `VARCHAR(255)` 的索引长度限制可能触发问题。可以分批转换，或用 gh-ost 这类工具在线执行。

**重命名列** 在 8.0 中虽然是 INSTANT，但旧代码会立刻失效。正确做法是**新增列 + 双写 + 双读 + 切换 + 删除旧列**，而不是 `RENAME COLUMN`。

同样的原则适用于改表名：直接 `RENAME` 会让旧代码查不到表。做法是新建表、双写、逐步切读，最后删旧表。

## 大表变更的执行方式

当表大到无法在业务低峰完成（比如几亿行），需要借助在线 DDL 工具。它们共享同一套原理：创建影子表、拷贝数据、用触发器或 binlog 追增量、原子替换。

```bash
# gh-ost：通过 binlog 追增量，对主库压力小，可在从库切换
gh-ost \
  --host=127.0.0.1 --port=3306 \
  --database=shop --table=orders \
  --alter="ADD INDEX idx_created_at (created_at), ALGORITHM=INPLACE, LOCK=NONE" \
  --chunk-size=2000 \
  --max-load="Threads_running=25" \
  --critical-load="Threads_running=50" \
  --allow-on-master \
  --execute

# 执行前先干跑，输出执行计划与预估时间，不改任何数据
gh-ost --host=127.0.0.1 --database=shop --table=orders \
  --alter="ADD INDEX idx_created_at (created_at)" --dry-run
```

`--max-load` 与 `--critical-load` 是这类工具最有价值的设计：当主库负载超过阈值时自动暂停，避免「迁移把业务打挂」。相比直接跑 `ALTER TABLE`，它多了一层保护。

对于必须停表的操作，可以设置锁等待超时让 DDL 快速失败，而不是让业务等它：

```sql
-- 最多等 5 秒获取元数据锁，拿不到就失败，避免阻塞后续查询
SET SESSION lock_wait_timeout = 5;
ALTER TABLE orders ADD COLUMN remark TEXT NULL;
```

## 回滚与数据校验

**DDL 大多不可回滚。** MySQL 的 DDL 不支持事务，一条 `ALTER` 执行完就无法「撤销」。因此迁移方案的回滚含义是：**准备好一条反向的 DDL，并确认它在时间与资源上可执行**。把「加列」的反向操作（删列）写清楚，比事后临时想更可靠。

**代码回滚必须不依赖 schema 回滚。** 新代码上线后发现问题，应当能直接回滚代码而不回滚 schema。这就要求新 schema 对旧代码是无害的：新加的列旧代码不读，新增的索引旧代码不用也不影响。

**数据校验分三层**：行数对比、关键字段聚合对比、抽样逐行对比。回填任务结束后必须有校验环节，否则「以为回填完了」是常见事故源。

```sql
-- 回填完整性校验：仍有 NULL 的行数应当为 0
SELECT COUNT(*) AS missing FROM orders WHERE currency IS NULL;

-- 抽样对比新旧字段的一致性（用于拆分字段或编码转换场景）
SELECT id, legacy_amount, amount, legacy_currency, currency
  FROM orders
 WHERE legacy_amount <> amount OR legacy_currency <> currency
 LIMIT 50;
```

## 迁移与发布的协同

迁移不是孤立动作，它与代码发布、开关、监控共同构成一次变更。一个可执行的顺序：

1. **前置**：在预发环境跑完整迁移流程，记录耗时与锁等待情况。
2. **扩展阶段**：只做向后兼容的 schema 变更（加列、加索引）。
3. **部署代码**：新代码兼容新旧两种结构，写入双写。
4. **数据迁移**：分批回填，全程监控复制延迟与主库负载。
5. **校验**：确认数据一致，确认无 NULL 与异常值。
6. **收缩阶段**：代码切换为只读新结构。
7. **清理**：删除旧列、旧索引。这一步与前一步之间应当间隔至少一个发布周期。

第 6 与第 7 步之间的间隔容易被压缩，结果是回滚时旧代码读不到被删的列。清理动作应当单独提交、单独上线，并且在确认「没有任何回滚可能」之后再做。

> 迁移脚本要进版本库，与代码一起评审。手工在生产执行的 SQL 无法追溯，也无法在预发复现。

## 常见坑

**在业务高峰执行 DDL。** 「加个字段很快」的想法忽略了 MDL 排队。任何 DDL 都应当在低峰执行，并设置锁等待超时。

**一条 UPDATE 改全表。** 长事务导致 undo 膨胀、主从延迟飙升、binlog 暴涨。回填必须分批。

**改完列名直接上线。** 旧实例在滚动更新期间还在用旧列名，直接 500。重命名必须走「新增 + 双写 + 切换」。

**忘记索引的副作用。** 加索引会在写入路径上增加开销，也可能改变查询计划导致某些查询变慢。加索引前后要对比关键查询的执行计划。

**外键与级联删除。** 在不停机场景下加外键会长时间持锁；`ON DELETE CASCADE` 的隐式删除在大表上可能造成意外的长事务。很多团队选择在应用层维护一致性。

**迁移脚本没有幂等性。** 执行失败重跑时，如果脚本不能重复执行（比如 `ADD COLUMN` 在已存在时报错），恢复过程会更混乱。用可重复执行的写法，或在脚本里判断存在性。

**备份没做就执行。** 任何不可回滚的操作前应当有备份或至少是快照。这一条老生常谈，但在「只是加一个索引」的时候最容易被跳过。

**没有观测迁移进度。** 大表变更可能跑几小时，必须能看到进度与剩余时间。gh-ost 会输出进度，直接跑 `ALTER` 则没有任何反馈。

## 参考资料

- MySQL 8.0 Reference Manual：Online DDL Operations 与 `ALGORITHM=INSTANT`
- gh-ost 官方文档：github.com/github/gh-ost
- 《高效 MySQL》相关章节：schema 变更与在线 DDL
- Percona Blog：MySQL 8.0 Instant Add Column 的限制与行为
