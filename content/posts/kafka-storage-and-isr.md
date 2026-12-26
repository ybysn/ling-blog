---
title: Kafka 存储、ISR 与副本机制
slug: kafka-storage-and-isr
date: 2026-10-18
description: Kafka 用分段日志加稀疏索引实现高吞吐持久化，ISR 与 acks 参数决定消息可靠性；讲清 Leader 选举、副本同步与常见配置坑。
category: 数据库
tags: [Kafka, 消息队列, 副本]
---

消息队列跑得快，常被归功于把数据放在内存里，但真正起作用的其实是磁盘上那些按偏移量命名的文件：写入只做追加，清理以段为单位，索引稀疏到能整个装进内存。持久化做好之后，问题就转到可靠性上——多个副本里谁算同步、发送端要等几个确认、主副本挂掉之后由谁接手。把日志结构、ISR 与确认机制放在一起看，常见的配置坑就很容易识别。

## 分区日志的物理结构

Kafka 的 Topic 被划分成若干分区（partition），每个分区是一个**只追加的有序日志**。日志在磁盘上不是一个大文件，而是切成多个**段**（segment）：

```text
/kafka-logs/orders-0/
  00000000000000000000.log      ← 数据文件
  00000000000000000000.index    ← 偏移索引（稀疏）
  00000000000000000000.timeindex ← 时间索引
  00000000000000012345.log      ← 下一个段，文件名是起始偏移量
  00000000000000012345.index
```

这种结构带来三个好处：**写入永远是追加**（顺序 IO，磁盘吞吐接近上限）；**过期清理以段为单位**（删除整个文件，不用逐条删）；**索引是稀疏的**（每 4KB 数据才记一条索引，索引文件小到可以整体映射进内存）。

稀疏索引的代价是查询要先二分找「最近的索引项」，再在数据文件里顺序扫描一小段。这个设计是刻意的：索引小到可以常驻内存，扫描的额外开销换来的是写入路径上不需要维护稠密索引。

```bash
# 查看某个分区的日志段与索引
kafka-log-dirs.sh --describe --bootstrap-server localhost:9092 \
  --topic-list orders

# 查看分区的起始/结束偏移量与 ISR
kafka-topics.sh --describe --bootstrap-server localhost:9092 --topic orders
```

`kafka-topics.sh --describe` 的输出里，`Leader`、`Replicas`、`Isr` 三个字段是理解副本机制的入口。

> 「Kafka 快是因为内存」是个流传很广的误解。Kafka 的吞吐主要来自顺序写、页缓存（page cache）和零拷贝（sendfile）。生产者写入的数据先落进操作系统页缓存，消费者读取时如果命中页缓存就直接发送，不需要经过 JVM 堆——这就是零拷贝省掉的两次上下文切换与两次拷贝。

## 副本、Leader 与 Follower

每个分区有多个副本，分布在不同的 broker 上：

| 角色 | 职责 |
|---|---|
| Leader | 处理所有读写请求，维护 ISR 列表 |
| Follower | 主动向 Leader 拉取消息，保持同步；不对外提供服务 |
| ISR | In-Sync Replicas，与 Leader 保持同步的副本集合 |

Follower 是**拉**模式：它定期发 `FetchRequest`，带上自己期望的下一条偏移量。Leader 通过比较各 Follower 的 `LEO`（Log End Offset，日志末尾偏移量）来维护 ISR：如果一个 Follower 落后超过 `replica.lag.time.max.ms`（默认 30 秒）没有追上，就被踢出 ISR；追上后再加回来。

这里有个细节：判断标准是「有没有发出 fetch 请求」，而不是「落后多少条消息」。因为网络慢或磁盘慢都会让 Follower 追不上，但只要它还在持续发请求，Kafka 就认为它是健康的——这是为了适应不同机器的吞吐差异，避免把慢机器误判为故障。

```text
分区 orders-0 的三个副本：
  Leader   broker 1  LEO=10500  HW=10500
  Follower broker 2  LEO=10500  HW=10500   ← 在 ISR 内
  Follower broker 3  LEO=10200  HW=10200   ← 落后 300 条，仍在 ISR 内（<30s）
```

`HW`（High Watermark，高水位）是「所有 ISR 副本都同步到的位置」，消费者只能读到 HW 之前的消息——这是为了保证消费到的消息不会因为 Leader 切换而丢失。

## acks 与可靠性

生产者端的 `acks` 参数决定一条消息要写几个副本才算成功：

| acks | 语义 | 可靠性 | 延迟 |
|---|---|---|---|
| `0` | 发出去就算成功 | 可能丢 | 最低 |
| `1` | Leader 写入成功即返回 | Leader 挂掉且未同步时丢 | 中 |
| `all`（或 `-1`） | 所有 ISR 都写入才返回 | 最高 | 最高 |

配合 `min.insync.replicas`（Broker 端）使用：当 ISR 中的副本数少于该值时，`acks=all` 的写入会被拒绝并抛出 `NotEnoughReplicasException`。这个组合是 Kafka 保证「不丢已确认消息」的标准配置，典型取值是副本数 3、`min.insync.replicas=2`、`acks=all`——允许挂一台，但要求至少两台确认。

还要注意 `enable.idempotence=true`（Kafka 3.0 起默认开启）。它解决的是生产者重试导致的**重复消息**：Broker 为每个生产者分配 PID，为每条消息附上序列号，重复的序列号会被丢弃。开启后 `acks` 会被强制设为 `all`，`retries` 默认 `Integer.MAX_VALUE`，`max.in.flight.requests.per.connection` 限制为 5（仍能保证单分区有序）。

> 幂等性只保证「单生产者单分区内的不重复」，跨分区、跨会话不保证。要做端到端的「恰好一次」，需要事务（`transactional.id`）配合消费者的 `isolation.level=read_committed`，而事务本身也只在 Kafka 内部有效，下游写入数据库的操作仍需业务自己保证幂等。

## 故障转移与 Leader 选举

Kafka 早期依赖 ZooKeeper 做元数据管理和 Controller 选举，2.8 引入 KRaft（Kafka Raft Metadata Mode），3.3 起 KRaft 可用于生产，4.0 移除了 ZooKeeper 支持。Controller 的职责是管理分区状态机、选出新的 Leader。

当 Leader 挂掉，Controller 从 ISR 里选一个新的 Leader。这里的关键是**只从 ISR 里选**（`unclean.leader.election.enable=false`，默认值），以保证新 Leader 拥有所有已提交的消息。如果允许非 ISR 副本当选（unclean election），可用性提高了，但会丢消息——这是一个明确的取舍，只在「可用性优先于数据完整性」的场景才开。

副本数、`min.insync.replicas`、`unclean.leader.election.enable` 三者的关系值得记住：

```bash
# 创建 topic 时指定副本与最小同步副本
kafka-topics.sh --create --bootstrap-server localhost:9092 \
  --topic orders --partitions 12 --replication-factor 3 \
  --config min.insync.replicas=2

# 查看与动态修改（部分配置支持动态调整）
kafka-configs.sh --bootstrap-server localhost:9092 \
  --entity-type topics --entity-name orders --describe
```

## 清理策略与常见坑

Kafka 支持两种清理策略（`cleanup.policy`）：

- `delete`（默认）：按时间（`retention.ms`）或大小（`retention.bytes`）删除整个段；
- `compact`：对每个 key 只保留最新值，适合「状态快照」类主题（如数据库变更的最终值），需要 `delete.retention.ms` 配合。

```bash
# 压缩主题示例：保留每个用户的最新状态
kafka-topics.sh --create --bootstrap-server localhost:9092 \
  --topic user-state --partitions 4 --replication-factor 3 \
  --config cleanup.policy=compact --config min.cleanable.dirty.ratio=0.3
```

`compact` 主题的 key 不能为 null，否则会报错。另外压缩是后台线程周期性做的，不是即时生效，`min.cleanable.dirty.ratio` 决定多久触发一次。

几个实践中的坑：

- **分区数只能增不能减**。增加分区会破坏「同 key 同分区」的保证（因为 `key % 分区数` 变了），依赖 key 有序的业务要谨慎。分区数要按峰值吞吐预留。
- **副本数不能超过 broker 数**，否则创建 topic 会报错，或者副本分布不均。
- **`replication.factor` 改了不会自动同步历史数据**，需要用 `kafka-reassign-partitions.sh` 做分区重分配，会占用磁盘与网络。
- **消费者组重平衡会阻塞消费**。`max.poll.interval.ms`（默认 5 分钟）超时会被踢出组，处理耗时的消息要调大或减小 `max.poll.records`。
- **`log.dirs` 配多目录不是 RAID**，Kafka 会把分区分散到不同目录，但单个分区只在一个目录，扩容需要重新分配。

## 消费与偏移量

消费者不删除消息，只记录自己读到了哪里。偏移量存在内部主题 `__consumer_offsets` 里，由消费者组协调器管理。这个设计带来一个重要性质：**消息的生命周期与消费无关**，保留多久由 `retention.ms` 决定，而不是「消费完就删」。

消费者组内的分区分配由协调器负责，重平衡（rebalance）时所有消费者都会暂停消费。Kafka 2.4 引入了增量协作重平衡（`partition.assignment.strategy` 可用 `CooperativeStickyAssignor`），把「全部暂停」变成「逐步迁移」，是降低重平衡停顿的关键改进。如果消费端有明显的延迟毛刺，先看是不是重平衡太频繁。

`auto.offset.reset` 的取值也要清楚：`earliest` 从最早的消息开始读，`latest` 只读新消息，`none` 则在找不到偏移量时直接报错。默认值是 `latest`——这意味着新建的消费组会「看不到历史消息」，很多人以为是消息丢了，其实是这个参数。

## 存储调优的几个参数

```bash
# Broker 端常见调整
log.segment.bytes=1073741824          # 段大小，默认 1GB
log.retention.hours=168               # 保留 7 天
log.retention.bytes=-1                # 不按大小限制（-1 表示无限）
log.index.interval.bytes=4096         # 稀疏索引的间隔
num.network.threads=3                 # 网络线程数
num.io.threads=8                      # 磁盘 IO 线程数
```

段大小调大能减少文件切换与索引重建的开销，但过期清理的粒度变粗（删除整个段，段越大，被删数据的时间跨度越不精确）。索引间隔调大则索引更稀疏、更省内存，但查询时要多扫一点数据。这些都是「用一点查询延迟换存储与写入效率」的取舍。

## 参考资料

- Apache Kafka 官方文档：Replication / Design
- Apache Kafka 官方文档：Topic Configurations（min.insync.replicas）
- Apache Kafka 官方文档：Log Compaction
- 《Kafka 权威指南》（第 2 版）
