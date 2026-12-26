---
title: SQLite 文件格式与适用边界
slug: sqlite-file-format
date: 2026-10-16
description: SQLite 数据库就是一个普通文件，内部由固定大小的页组成，用 B 树组织表和索引；讲清它的格式、并发模型以及什么时候不该用它。
category: 数据库
tags: [SQLite, 存储, 嵌入式]
---

SQLite 没有服务进程，你的程序只是链接了一个库，直接读写磁盘上的文件，没有网络也没有账号权限。这份简洁换来零运维与单文件备份的便利，代价是写并发有限、不能多机共享。把它当教学玩具、或者当成 MySQL 的替代品，两种看法都偏了。这篇从文件头与页布局讲起，看 B 树怎样组织表和索引、动态类型系统如何运作、WAL 下的并发模型是什么样，以及何时该果断换掉它。

## 一个文件就是一个数据库

SQLite 最反直觉的地方是：**它没有服务进程**。整个数据库就是一个文件（或一组文件），你的程序通过链接进进程的库直接读写这个文件。没有网络、没有连接、没有认证、没有权限——权限靠文件系统权限。

这带来几个直接的好处：零运维、单文件便于备份与传输、读操作极快（不需要网络往返）、适合移动端和边缘设备。代价也很明确：写并发能力有限、没有网络访问、不适合多机共享。理解这个边界，比记住它的语法更重要。

```bash
# 查看数据库文件的基本信息（页大小、页数、编码）
sqlite3 app.db "PRAGMA page_size; PRAGMA page_count; PRAGMA encoding;"

# 只读打开（避免误写），并显示表结构
sqlite3 -readonly app.db ".schema"

# 备份：直接用文件复制，或在运行中导出
sqlite3 app.db ".backup backup.db"
```

> 「SQLite 只是玩具」和「SQLite 能替代 MySQL」都是误解。官方的定位很明确：它是**嵌入式**数据库，适合「应用本地存储」，不适合「多客户端通过网络访问」。这个判断标准几乎可以解决所有选型争论。

## 页结构与文件布局

SQLite 的文件由固定大小的**页**组成（默认 4096 字节，由 `PRAGMA page_size` 决定），文件头部 100 字节记录元信息：

| 偏移 | 内容 |
|---|---|
| 0-15 | 魔数 `SQLite format 3\000` |
| 16-17 | 页大小（以 2 的幂表示，65536 存为 1） |
| 28-31 | 数据库中的页数 |
| 40-43 | 模式 cookie（schema 变更时自增） |
| 52-55 | 最大的 B 树根页编号 |
| 100 起 | 第 1 页的 B 树页头（`sqlite_schema` 表） |

第 1 页既存文件头，又存 `sqlite_schema` 表（旧名 `sqlite_master`），里面记录所有表、索引、视图、触发器的 SQL 定义。所以第 1 页损坏意味着整个库不可读——这也是为什么 SQLite 的页内都有校验和（仅 WAL 模式下的 WAL 帧有，主库文件没有），损坏检测要靠 `PRAGMA integrity_check`。

每个 B 树页有两种类型：内部页（存 key 和子页指针）和叶子页（存 key 和 payload）。payload 太长会溢出到溢出页，形成一个链表。这点和 InnoDB 的溢出页设计类似，都是为了在页内保持紧凑。

```sql
-- 查看页统计与 B 树深度
PRAGMA page_size;
PRAGMA page_count;
PRAGMA freelist_count;   -- 空闲页数（删除后未回收）
PRAGMA integrity_check;  -- 完整性检查，大库会慢
```

`freelist_count` 长期大于 0 说明删除后空间没有回收，`VACUUM` 会重建整个文件并整理空间，代价是临时占用约两倍磁盘、且期间需要排他锁。

## B 树与查询

SQLite 的表是 B 树（不是 B+ 树），有两种形式：**rowid 表**（普通表，默认）和 **WITHOUT ROWID 表**。前者的叶子页存整行数据，索引叶子页存主键 rowid；后者直接把主键作为 B 树 key，整行数据存在叶子页里——对于「主键本身就是查询条件」的小表，WITHOUT ROWID 能省一次查找，减少存储。

```sql
-- 普通 rowid 表
CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT);

-- WITHOUT ROWID 表：主键直接组织数据，适合主键即查询条件的窄表
CREATE TABLE kv (
  key TEXT PRIMARY KEY,
  value BLOB
) WITHOUT ROWID;

-- 看某个查询用了什么
EXPLAIN QUERY PLAN SELECT * FROM users WHERE name = 'ling';
```

`EXPLAIN QUERY PLAN` 的输出形如 `SEARCH users USING INDEX idx_name (name=?)` 或 `SCAN users`，判断是否走索引直接看有没有 `SCAN`。SQLite 的查询优化器比 MySQL 简单得多，基本就是「有可用索引就走、否则全表扫描」，很少出现复杂的计划跳变——这反而是它可预测的优点。

## 类型系统：动态类型

SQLite 用**动态类型**（storage class），有五种：`NULL`、`INTEGER`、`REAL`、`TEXT`、`BLOB`。列声明里的类型只是「亲和性」（affinity）提示，不是硬约束：

| 声明类型 | 亲和性 | 行为 |
|---|---|---|
| `INTEGER` / `INT` | INTEGER | 能转整数就存整数 |
| `TEXT` / `VARCHAR(255)` | TEXT | 存文本 |
| `REAL` / `DOUBLE` | REAL | 存浮点 |
| `BLOB` / 无类型 | BLOB | 原样存 |
| `NUMERIC` | NUMERIC | 尽量存整数或浮点 |

这意味着 `INSERT INTO users(id) VALUES ('abc')` 在 `id INTEGER` 的列上**不会报错**，会存成文本 `'abc'`。这个设计方便了原型开发，却是生产事故的常见来源。需要约束就显式加 `CHECK(typeof(id) = 'integer')` 或者用 `STRICT` 表（SQLite 3.37 起支持）：

```sql
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  age INTEGER CHECK (age >= 0)
) STRICT;
```

`STRICT` 表强制类型检查，插入类型不符会直接报错，是新项目的推荐选择。注意 `STRICT` 表不支持 `VARCHAR(255)` 这类声明（要用 `TEXT`），也不支持未声明的类型。

## 并发模型与 WAL

SQLite 的并发是**库级锁**：默认的 journal 模式下，读和写互斥，同一时刻只能有一个写者。WAL（Write-Ahead Logging）模式改善了这一点：读不阻塞写、写不阻塞读，但**仍然只有一个写者**。

```sql
-- 开启 WAL 模式（会生成 -wal 和 -shm 文件）
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;   -- WAL 下的推荐值，崩溃可能丢最后一个事务
PRAGMA busy_timeout = 5000;    -- 遇到锁等待 5 秒再报错
```

| 模式 | 读-读 | 读-写 | 写-写 |
|---|---|---|---|
| journal（默认） | 并发 | 互斥 | 互斥 |
| WAL | 并发 | 并发 | 互斥 |

`busy_timeout` 很关键：默认是 0，遇到 `SQLITE_BUSY` 立刻报错，很多「数据库被锁」的问题其实是没设超时。另外 WAL 模式下 `-wal` 文件会随写入增长，只有 `PRAGMA wal_checkpoint` 才会合并回主文件，所以长期运行的服务要配置 `wal_autocheckpoint`（默认 1000 页）。

`PRAGMA synchronous` 的取值影响持久性：`FULL` 每次提交都 fsync，`NORMAL` 在 WAL 下只在 checkpoint 时 fsync，崩溃可能丢最后一个事务但不会损坏数据库。对大多数应用 `NORMAL` 是合理的取舍。

> 多个进程同时写同一个 SQLite 文件，靠的是文件系统锁（`fcntl` 或 Windows 的锁定 API）。在网络文件系统（NFS、SMB）上这些锁可能不可靠，官方明确不建议把 SQLite 放在网络盘上。这一点在容器化部署时特别容易踩到——挂载的 volume 如果不是本地文件系统，写并发就可能损坏数据。

## 什么时候不该用

把边界说清楚比列优点更有价值：

- **高并发写入**：只有一个写者，写入吞吐受限于单个进程的提交速度。需要多写者就该换 MySQL/PostgreSQL。
- **多机共享访问**：SQLite 没有网络协议，多个主机同时访问同一文件必然出问题。
- **需要细粒度权限与用户管理**：没有用户概念，权限只有文件系统一层。
- **超大数据库**：虽然理论上限是 281TB，但单文件过大时备份、`VACUUM`、`integrity_check` 都会很慢，且没有分区能力。
- **需要高可用的场景**：没有原生复制（虽然有 Litestream、LiteFS 这类方案做 WAL 流式备份，但属于外部组件）。

反过来，它非常适合：移动 App 本地缓存、桌面应用的配置与状态、IoT 设备的数据落盘、单机 CLI 工具、测试环境的内存数据库（`file::memory:`）、以及作为「数据文件格式」替代自定义二进制格式——因为 SQLite 的格式有长期兼容承诺（官方承诺到 2050 年，新版本可以读旧文件）。

## 备份与迁移

单文件的一个好处是备份简单，但不能直接 `cp` 正在写入的库——WAL 模式下主文件与 `-wal` 文件必须一致，复制过程中如果有写入，拿到的可能是撕裂的状态。正确做法有三种：

```bash
# 1. 在线备份 API（命令行封装），会加锁保证一致性
sqlite3 app.db ".backup /backup/app-20261016.db"

# 2. 导出为 SQL 文本（跨版本迁移最可靠）
sqlite3 app.db ".dump" > /backup/app.sql
sqlite3 new.db < /backup/app.sql

# 3. 检查一致性
sqlite3 app.db "PRAGMA integrity_check;"
```

`.dump` 导出的是 SQL 语句，跨 SQLite 版本迁移最稳妥，但大库会很慢；`.backup` 是页级复制，快且一致。备份后建议跑一次 `PRAGMA integrity_check`——它默认只检查几项，`PRAGMA integrity_check(1)` 会做更彻底的校验。

跨版本升级时要注意 `PRAGMA user_version`（应用自己维护的版本号）和 `PRAGMA schema_version`（SQLite 内部用，schema 变更时自增）的区别。迁移逻辑通常写在 `user_version` 上：读出当前版本号，依次执行从 N 到 N+1 的迁移脚本，最后更新版本号。

还有一个容易被忽略的细节：**SQLite 的写入是事务性的，但 DDL 也在事务里**。`CREATE TABLE`、`ALTER TABLE` 都可以回滚，这让「一个迁移脚本里混着 DDL 和 DML」变得可行，但也意味着长时间持有事务会阻塞其他写者。迁移脚本里不要做耗时的大批量数据处理，必要时分批提交。

## 参考资料

- SQLite 官方文档：Database File Format
- SQLite 官方文档：Write-Ahead Logging
- SQLite 官方文档：Appropriate Uses For SQLite
- SQLite 官方文档：Strict Tables
