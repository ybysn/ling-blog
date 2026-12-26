---
title: Redis 持久化：RDB、AOF 与混合模式
slug: redis-persistence
date: 2026-10-16
description: RDB 快照和 AOF 日志各自的取舍在哪？为什么 4.0 之后要用混合模式，以及持久化配置里最该改的几个参数。
category: 数据库
tags: [Redis, 持久化, 运维]
---

进程一挂，内存里的东西就没了；能接受丢多少，决定了该用快照还是日志。RDB 把某一刻的全量数据写成二进制文件，恢复快但要 fork 子进程，写时复制还会顶高内存峰值；AOF 记的是写命令，丢得少但文件更大、恢复更慢。把两者的账算清，也就明白 4.0 之后混合模式为何成了默认、重启时按什么顺序加载，以及最该改的几个配置项。

## 为什么需要持久化

Redis 是内存数据库，进程退出内存就没了。持久化要解决两件事：

- **重启恢复**：进程挂了、机器重启了，数据还能回来；
- **备份与迁移**：把数据搬到另一个实例或另一台机器。

两者对「丢多少数据能接受」的要求不同，这也决定了 RDB 和 AOF 的定位。

## RDB：某一时刻的全量快照

RDB 把内存里的数据**序列化成二进制文件**（`dump.rdb`）。恢复时直接把文件读回内存，速度极快。

触发方式：

```bash
# 手动
redis-cli SAVE      # 阻塞主线程，生产环境禁用
redis-cli BGSAVE    # fork 子进程写盘，主进程继续服务

# 自动（配置）
redis-cli CONFIG GET save
# 900 1      900 秒内至少 1 次修改就触发
# 300 100    300 秒内至少 100 次
# 60 10000   60 秒内至少 10000 次
```

**BGSAVE 依赖 fork + 写时复制（COW）**。fork 后父子进程共享内存页，子进程遍历内存时如果父进程改了某页，内核就复制一份给子进程。所以：

- fork 本身会短暂阻塞主线程（要复制页表），内存越大阻塞越久；
- 写入越频繁，COW 复制的页越多，内存峰值可能翻倍。

这两个点决定了 RDB 在生产上的注意事项：**内存使用率不要超过一半**，留出 COW 空间；**关闭透明大页（THP）**，否则 fork 时的页表复制和 COW 粒度会变大，延迟抖动明显。

```bash
# 关闭透明大页（临时）
echo never > /sys/kernel/mm/transparent_hugepage/enabled
```

RDB 的优缺点：

| 优点 | 缺点 |
|---|---|
| 单文件，适合备份和传输 | 快照间隔内宕机会丢数据 |
| 恢复速度快（直接加载） | fork 时阻塞，大内存实例影响明显 |
| 文件紧凑，体积小 | 无法做到秒级持久化 |

## AOF：追加写命令日志

AOF（Append Only File）记录的是**写命令本身**。恢复时重放这些命令，结果和原状态一致。

工作流程分三步：

1. 命令执行后追加到 `aof_buf`（进程内缓冲区）；
2. 按 `appendfsync` 策略写入内核；
3. 内核刷盘。

`appendfsync` 的三个取值是关键：

| 取值 | 行为 | 最多丢多少 | 性能 |
|---|---|---|---|
| `always` | 每条命令都 fsync | 几乎不丢 | 最差，每次写都要等磁盘 |
| `everysec` | 每秒 fsync 一次 | 约 1 秒 | 默认值，推荐 |
| `no` | 交给操作系统决定 | 不定，可能几十秒 | 最好，风险不可控 |

**`everysec` 是绝大多数场景的正确选择**，它在「最多丢 1 秒数据」和「性能接近无 fsync」之间取了平衡。

AOF 文件会越来越大（记录的是命令而不是状态），所以需要**重写**：fork 子进程，把当前内存状态转成最小命令集写一个新文件，期间的新命令记到 AOF 重写缓冲区，最后合并。

```bash
redis-cli CONFIG GET auto-aof-rewrite-percentage   # 默认 100，文件翻倍就重写
redis-cli CONFIG GET auto-aof-rewrite-min-size     # 默认 64mb，低于这个不重写
redis-cli BGREWRITEAOF                             # 手动触发
```

## 混合模式：4.0 之后的默认选择

RDB 恢复快但会丢数据，AOF 丢数据少但恢复慢（要重放全部命令）。**Redis 4.0 引入混合持久化**，把两者结合：

- AOF 重写时，前半段写 **RDB 格式的全量快照**；
- 后半段追加**增量命令**（AOF 格式）。

文件开头是 `REDIS` 魔数的 RDB 内容，后面接着命令流。恢复时先加载 RDB 部分（快），再重放增量命令（少）。这样既保证了恢复速度，又控制了数据丢失窗口。

```bash
redis-cli CONFIG SET aof-use-rdb-preamble yes   # 4.0+ 默认开启
```

**注意**：开启混合模式后，`appendonly.aof` 文件不再是纯文本，**不能用文本编辑器直接查看**，也不能直接 `cat` 分析。要用 `redis-check-aof` 或者接受这个事实。

## 选型建议

| 场景 | 建议 |
|---|---|
| 纯缓存，数据丢了能重建 | 只开 RDB，甚至不开持久化 |
| 数据有业务价值（会话、计数、排行榜） | AOF + `everysec`，或混合模式 |
| 需要定期备份 | RDB 快照 + 定时 `scp`/对象存储 |
| 恢复速度敏感（大实例） | 混合模式，RDB 部分负责快 |

一个常见的折中方案：**主节点只开 AOF，从节点开 RDB 做备份**。主节点承担写入延迟，从节点的 RDB 用于灾备，互不干扰。

## 重启加载顺序

Redis 启动时如果 `appendonly yes` 且 AOF 文件存在，**优先加载 AOF**，忽略 RDB。这是因为 AOF 通常更新更完整。如果 AOF 文件损坏无法加载，Redis 会拒绝启动，此时可以：

```bash
# 检查 AOF 文件完整性
redis-check-aof appendonly.aof

# 修复（截断到最后一个完整命令）
redis-check-aof --fix appendonly.aof
```

`--fix` 会丢弃尾部不完整的命令，**有数据丢失风险**，修复前先备份。

## 运维要盯的几个点

**1. `rdb_bgsave_in_progress` 和 `rdb_last_bgsave_status`**

```bash
redis-cli INFO persistence
```

关注 `rdb_last_bgsave_status:ok`、`aof_last_bgrewrite_status:ok`、`aof_last_write_status:ok`。任一变成 `err` 说明落盘失败（常见于磁盘满、权限问题），要立刻处理。

**2. `aof_delayed_fsync`**

这个值大于 0 说明 `everysec` 策略下主线程 fsync 被延迟了，通常是磁盘 IO 跟不上，会带来延迟毛刺。

**3. fork 耗时**

`INFO stats` 里的 `latest_fork_usec` 记录了最近一次 fork 的微秒数。超过 100ms 就要查原因：内存太大、THP 没关、虚拟机快照。

**4. 磁盘空间**

AOF 重写期间会同时存在旧文件和新文件，**磁盘至少要留出 2 倍 AOF 大小的余量**。`BGSAVE` 失败最常见的原因就是 `MISCONF Redis is configured to save RDB snapshots, but is currently not able to persist to disk`——磁盘写满或 `vm.overcommit_memory` 为 0 导致 fork 失败。

```bash
# fork 需要足够的内存 overcommit 空间
sysctl vm.overcommit_memory
# 建议设为 1
```

## 一个容易忽略的事实

**持久化不等于高可用**。RDB/AOF 只能保证「重启后数据还在」，不能保证「主节点挂了服务不停」。后者需要主从复制 + 哨兵/集群。持久化文件可能因为异步复制延迟而落后于主节点，主从切换时仍可能丢数据（`min-replicas-to-write` 可以缓解）。这两件事要分开考虑。

## 一个完整的最小配置

把上面讲的整理成一份可以直接抄的配置（只列持久化相关项）：

```conf
# RDB 自动触发点：900 秒 1 次、300 秒 10 次、60 秒 1 万次
save 900 1
save 300 10
save 60 10000

# 快照写失败时停止写入（避免「以为存了其实没存」）
stop-writes-on-bgsave-error yes
rdbcompression yes
rdbchecksum yes
dbfilename dump.rdb
dir /var/lib/redis

# AOF
appendonly yes
appendfsync everysec
no-appendfsync-on-rewrite no
auto-aof-rewrite-percentage 100
auto-aof-rewrite-min-size 64mb

# 4.0+ 混合持久化
aof-use-rdb-preamble yes
```

两个参数值得单独说：

- `stop-writes-on-bgsave-error yes` 是默认值，好处是磁盘写满时**宁可拒绝写入也不默默丢数据**；坏处是磁盘满会导致业务整体不可写。要不要改这个默认值，取决于你更怕「数据丢了不知道」还是更怕「服务不可用」。
- `no-appendfsync-on-rewrite no` 是默认值。改成 `yes` 时，AOF 重写期间主线程不做 fsync，能避免磁盘 IO 争抢导致的延迟毛刺，代价是重写期间最多丢更多数据。**这个参数是「延迟 vs 数据安全」的取舍**，磁盘本身是 SSD 的话保持默认即可。

## 主从复制下的持久化取舍

生产上通常主从都开，但职责不同：

| 节点 | RDB | AOF | 理由 |
|---|---|---|---|
| 主节点 | 关 | 开（everysec） | 避免 BGSAVE 的 fork 阻塞影响写入延迟 |
| 从节点 | 开 | 关 | 用 RDB 做备份和灾备，fork 阻塞不影响客户端 |

这样主节点只在 AOF 重写时 fork，从节点承担 RDB 的 fork 代价。**注意：从节点关掉 AOF 之后，主从切换时新主可能没有 AOF 文件**，启动时会去加载旧的 RDB，数据会倒退。所以切换流程里要确认新主的持久化配置，或者干脆所有节点都开 AOF（只是主节点用 `no-appendfsync-on-rewrite yes`）。

还有一个常被忽略的点：**主从复制本身也是「持久化」的一部分**。如果主节点宕机、从节点数据更新，可以提升从节点来恢复，不必依赖 RDB/AOF。但这要求 `repl-diskless-sync`（无盘复制）和复制积压缓冲区配置合理，否则从节点重连时可能需要全量同步，反而触发一次大 RDB 传输。

## 参考资料

- Redis 官方文档：Redis persistence
- Redis 官方文档：Redis persistence demystified（作者博客）
- 《Redis 设计与实现》第 10 章 · RDB 持久化、第 11 章 · AOF 持久化
