---
title: redo、undo、binlog 三种日志
slug: mysql-redo-undo-binlog
date: 2026-10-26
description: redo、undo 与 binlog 各自解决什么问题，两阶段提交为什么不能省，以及几个刷盘参数背后的持久性取舍。
category: 数据库
tags: [MySQL, 日志, 持久化]
---

提交成功的提示弹出来了，机器却在下一秒断电——数据凭什么还在？MySQL 靠的不是一份日志，而是三份分工明确的日志：一份为崩溃恢复兜底，一份负责回滚和旧版本，一份把变更送到别的实例上去。这篇划清它们各自所在的层与边界，再解释两阶段提交为什么省不掉，以及几个刷盘参数背后那些「会丢多少」的取舍。

## 三种日志各管什么

MySQL 里最容易被混为一谈的三个日志，其实属于不同层、解决不同问题：

| 日志 | 所在层 | 内容形式 | 主要用途 | 生命周期 |
|---|---|---|---|---|
| redo log | InnoDB 引擎层 | 物理日志，页内偏移改成了什么 | 崩溃恢复（前滚） | 循环写，覆盖即丢弃 |
| undo log | InnoDB 引擎层 | 逻辑日志，记录相反的操作 | 事务回滚、MVCC 快照读 | 无活跃 ReadView 后由 purge 回收 |
| binlog | Server 层 | 逻辑日志，记录数据变更事件 | 主从复制、按时间点恢复 | 按过期策略清理 |

三者的边界很清晰：redo 保证「已提交的事务不丢」，undo 保证「未提交的事务能撤销、老版本能读到」，binlog 保证「一份变更可以复制到别处」。

> WAL（Write-Ahead Logging）的核心是：先顺序写日志、再异步刷数据页。日志是顺序 IO，数据页是随机 IO，把随机写推迟并合并，是数据库能扛住高并发写入的前提。

## redo log：把随机写变成顺序写

缓冲池里的页被修改后成为脏页，脏页刷盘是随机 IO，而且一个事务可能改动很多页、分散在磁盘各处。InnoDB 的办法是：修改先记入 redo log buffer，提交时把 redo 顺序刷到磁盘，脏页交给后台线程慢慢刷。

redo log 是**循环写**的：整个 redo 空间被当成一个环，`write pos` 是当前写位置，`checkpoint` 是可以安全擦除的位置，两者之间的部分就是尚未落盘的数据页对应的日志。如果 `write pos` 追上 `checkpoint`，说明日志空间用尽，此时必须强制刷脏推进 checkpoint，写入会被阻塞——这正是 redo 太小导致「周期性抖动」的原因。

版本差异要注意：MySQL 8.0.30 之前用 `innodb_log_file_size × innodb_log_files_in_group` 控制大小；8.0.30 起改为 `innodb_redo_log_capacity`，redo 文件位于数据目录的 `#innodb_redo` 下，默认 32 个文件，且支持在线动态调整。

## undo log：回滚与 MVCC 的地基

undo 记录的是「怎么撤销这次修改」：`INSERT` 的 undo 是删除这条记录，`UPDATE` 的 undo 是把被改的列写回旧值。因此 `ROLLBACK` 就是按相反顺序重放 undo。

undo 有两类：**insert undo**（只用于回滚，事务提交后即可丢弃）和 **update undo**（要留给 MVCC 读旧版本，必须等没有 ReadView 需要它才能清理）。这就是为什么大量 `UPDATE`/`DELETE` 比大量 `INSERT` 更容易造成 undo 膨胀。

还要注意：undo 页本身的修改同样受 redo 保护，否则崩溃后 undo 也会坏掉，事务就无从回滚。另外 undo 的写入也是先写 undo 记录、再改数据页，这样 MVCC 才能保证「先改指针、后改数据」的顺序安全。

## binlog：复制与时间点恢复

binlog 是 Server 层的日志，所有存储引擎共用，格式有三种：

- `STATEMENT`：记录原始 SQL。日志小，但含有 `UUID()`、`NOW()`、无 `ORDER BY` 的 `LIMIT` 等不确定语句时主从不一致；
- `ROW`：记录每一行的前后镜像。MySQL 8.0 默认值，复制最安全，日志体积大；
- `MIXED`：默认按 STATEMENT，遇到不安全语句自动切 ROW。

配合 `binlog_row_image`（`FULL`/`MINIMAL`）可以进一步控制 ROW 格式记录多少列，`MINIMAL` 只记主键和被改列，省空间但要求表有主键。

按时间点恢复的典型流程是：恢复最近一次全量备份，再用 `mysqlbinlog` 重放之后的 binlog。

```bash
# 查看当前 binlog 列表与位点
mysql -uroot -p -e "SHOW BINARY LOGS;"

# 解析 ROW 格式 binlog，-v 显示解码后的行数据
mysqlbinlog --base64-output=DECODE-ROWS -v /var/lib/mysql/binlog.000123 \
  --start-datetime="2026-10-26 09:00:00" \
  --stop-datetime="2026-10-26 09:30:00" > /tmp/binlog.txt
```

## 两阶段提交为什么不能省

如果 redo 和 binlog 各自独立提交，崩溃时必然出现不一致：

- 先写 binlog 再写 redo：崩溃后主库回滚了，但从库已经重放了这条事务，多数据；
- 先写 redo 再写 binlog：主库有、从库没有，少数据。

所以 InnoDB 用**两阶段提交**：先把 redo 写成 `prepare` 状态，然后写 binlog，最后把 redo 改成 `commit`。崩溃恢复时，若 redo 已是 `commit` 就提交；若是 `prepare`，则去 binlog 里找对应 XID——binlog 完整就提交，不完整就回滚。判断标准就是 binlog 里有没有这条事务。

为了降低两次刷盘带来的延迟，MySQL 还做**组提交**（group commit），把并发的多个事务合成一批，按 flush、sync、commit 三个阶段依次推进，用 `binlog_group_commit_sync_delay` 与 `binlog_group_commit_sync_no_delay_count` 控制攒批的时间与数量。

## 参数与常见坑

`innodb_flush_log_at_trx_commit` 决定提交时 redo 怎么刷：

| 取值 | 行为 | 丢数据风险 |
|---|---|---|
| 1（默认） | 每次提交 `fsync` redo | 不丢已提交事务 |
| 2 | 每次提交写到 OS 缓存，每秒 `fsync` | 实例崩溃不丢，主机掉电可能丢约 1 秒 |
| 0 | 每秒写并 `fsync` | 实例崩溃也可能丢约 1 秒 |

`sync_binlog` 同理，MySQL 8.0 默认为 1。两者都设成 1（俗称「双 1」）是金融级配置，代价是每次提交至少两次 `fsync`；为了吞吐把它调成 2 或 0 时，要明确业务能接受丢失多少秒的数据。

> 「双 1」保证的是已提交事务不丢。如果业务自己做了幂等和重试，或者数据可以从上游重算，把 `sync_binlog` 降到 100 换取吞吐是常见取舍——但这是个业务决策，不是 DBA 的偏好。

其余几个常被忽略的点：

- **redo 太小会抖动**：checkpoint 被频繁强制推进，TPS 出现周期性下跌。8.0.30+ 用 `innodb_redo_log_capacity` 调整，一般建议能扛住一段时间的写入高峰。
- **长事务推迟一切清理**：未提交事务持有的 ReadView 让 undo 不能回收，同时 binlog 也无法按序清理（大事务提交前，binlog 的位点不能推进）。
- **`binlog_format` 改为 ROW 之后仍要查 `binlog_row_image`**：`MINIMAL` 下 `UPDATE` 事件只带主键与被改列，一些 CDC 工具解析时容易踩坑。
- **`TRUNCATE`、`DROP` 也会写 binlog**，但 `TRUNCATE` 在 ROW 格式下是语句事件，不是行事件，基于行解析的工具要单独处理。
- **`mysqlbinlog` 回放前先确认位点**：`--start-position` 与 `--stop-position` 比时间更可靠，因为同一秒内可能有很多事务。

## 崩溃恢复时到底发生了什么

重启后 InnoDB 扫描 redo，找出所有未刷脏的页对应的记录，按页号组织后逐页重放，这一步叫前滚（roll-forward）。因为 redo 记录的是「页内某偏移处改成了什么」，重放是幂等的，同一个页重放多次结果一致，所以不需要额外的版本号判断，也不需要依赖数据页的当前状态。这就是物理日志相对逻辑日志的优势：恢复快、与页状态解耦。

前滚完成后，还要处理回滚段里那些未提交的事务，按 undo 逐个撤销，这一步叫回退（roll-back）。两个阶段都要走完，数据库才对外提供服务。所以恢复时间取决于两个因素：需要重放的 redo 量，以及未提交事务的大小。redo 容量调大能减少 checkpoint 的强制推进次数，但也意味着极端情况下需要重放更多日志，恢复时间变长——这是容量与恢复时间之间的取舍，不是越大越好。

三种日志的写入顺序也值得记住：`UPDATE` 语句先把旧值写进 undo，改内存页，再把修改写进 redo；提交时 redo 进 prepare，然后 Server 层写 binlog，最后 redo 改 commit。任何一步崩溃，都能靠「redo 的 XID 与 binlog 的 XID 是否配对」判断该提交还是回滚，这就是两阶段提交的容错基础。

## 参考资料

- MySQL 8.0 Reference Manual：The Redo Log
- MySQL 8.0 Reference Manual：The Binary Log
- MySQL 8.0 Reference Manual：InnoDB Undo Logs
- 《MySQL 技术内幕：InnoDB 存储引擎》（第 2 版），第 3 章 存储引擎
