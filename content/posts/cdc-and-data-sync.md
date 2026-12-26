---
title: CDC 与数据同步
slug: cdc-and-data-sync
date: 2026-10-22
description: 从 binlog 到 ES 的同步为什么不能靠业务双写。解析 CDC 的实现方式、Exactly-once 的保证边界、DDL 变更与顺序性问题，以及同步链路的监控要点。
category: 系统设计
tags: [CDC, 数据同步, 架构]
---

订单写进 MySQL 之后，还要更新 ES、Redis 和数仓，于是业务代码里写三遍——这条路的缺陷是结构性的：没有原子性、顺序不可控、每加一个下游就改一次代码。CDC 换了个思路，不改业务，直接读 binlog、WAL、oplog。这篇比较日志解析、查询轮询、触发器写入三种实现的代价，拆开所谓 exactly-once 的真实边界，讲顺序性与 DDL 变更的麻烦，以及什么情况下压根不该上 CDC。

## 双写为什么一定会出问题

一个常见的需求：订单写进 MySQL，同时要更新 Elasticsearch 供搜索，还要更新 Redis 缓存和数仓。最直接的实现是在业务代码里写三遍。

这种双写方案的缺陷是结构性的：

- **没有原子性**。写 MySQL 成功、写 ES 失败，两边数据永久不一致。加事务也解决不了，ES 不参与 MySQL 事务。
- **顺序不可控**。两个线程更新同一行，MySQL 按主键加锁保证顺序，ES 的文档版本可能因为网络乱序被旧值覆盖。
- **耦合**。每加一个下游就要改一次业务代码，发一次版。
- **性能**。同步写 ES 会把 ES 的抖动传导给下单接口。

CDC（Change Data Capture，变更数据捕获）的思路是：**不要改业务代码，直接读数据库的日志**。MySQL 的 binlog、PostgreSQL 的 WAL、MongoDB 的 oplog 都完整记录了每一次数据变更，把它解析出来喂给下游即可。

> CDC 的价值不在于"能同步数据"，而在于把数据同步从业务代码里解耦出来。业务只关心自己的库，下游的增删改由日志驱动的管道负责。

## 三种实现方式

| 方式 | 原理 | 对源库影响 | 一致性 | 典型工具 |
|---|---|---|---|---|
| 日志解析 | 读 binlog / WAL | 极低，只读日志 | 强，按事务提交顺序 | Debezium、Canal、Flink CDC |
| 查询轮询 | 定时查 `update_time > last` | 中，高频查询 | 弱，依赖时间字段 | 自研脚本 |
| 触发器写入 | 表上挂 trigger 写变更表 | 高，影响写入 | 中，需额外清理 | 老系统、Oracle |

日志解析是主流。以 Debezium 为例，它伪装成 MySQL 的从节点，接收 binlog 事件流，把 row 级别的 insert/update/delete 转成 JSON 写入 Kafka。配置要点是 `binlog_format=ROW`（MIXED 或 STATEMENT 拿不到变更前后的完整值）和 `binlog_row_image=FULL`（否则 update 事件只有被改的列）。

轮询方式虽然简陋，但有一个隐藏优势：**它天然支持全量重刷**。日志解析只能从某个位点开始，历史数据需要单独做一次快照；而轮询可以直接把全表读一遍。实际项目里通常是"全量快照 + 增量日志"两段式。

```python
# 两段式同步：先快照，再从快照位点开始追增量
def bootstrap(table, start_binlog_pos):
    snapshot = db.query(f"SELECT * FROM {table}")          # 一致性快照
    for row in snapshot:
        kafka.send(f"snapshot.{table}", row)
    # 关键：快照期间产生的变更也要补上，用位点对齐
    stream_from(start_binlog_pos)                          # 从快照开始时的位点追增量
    # 下游按主键做 upsert，天然幂等，快照与增量重叠不会产生重复
```

注意这里的工程要点：**快照和增量的衔接必须基于同一个位点**。Debezium 的做法是在低水位（low watermark）处记录 binlog 位点，快照期间读的是事务一致性视图。自己写脚本时最容易犯的错误是"先快照、后取当前位点"，中间的变更就丢了。

## Exactly-once 的真实含义

CDC 管道常被宣称"exactly-once"，但需要拆开看：

- **源端到 Kafka**：靠 binlog 位点（offset）保证不丢，重启时从位点继续。可能重复，因为位点提交在消息发送之后。
- **Kafka 到下游**：取决于下游的幂等能力。写 ES 用文档 ID 做覆盖，是幂等的；写 MySQL 用 `INSERT ... ON DUPLICATE KEY UPDATE` 也是幂等的。
- **跨全链路**：只能做到"至少一次 + 下游幂等"，这就是事实上的精确一次。

所以设计 CDC 管道的第一原则是：**所有 sink 都必须幂等**。不要指望框架替你做去重，这和幂等与重试里讲的原则一样，只是换了个场景。

## 顺序性与 DDL

**顺序性**是 CDC 最容易踩的坑。单表内的变更顺序由 binlog 保证，但一旦分多个 topic 或者下游多分区，顺序就没了。例如订单先创建后取消，如果两条消息进了不同分区，下游可能先消费到"取消"，再消费到"创建"，最终数据变成"未取消"。解决办法是以主键做分区键，保证同一行的事件进同一分区。

**DDL 变更**是另一个坑。上游加了一列，CDC 事件的 schema 变了，下游的消费者可能直接解析失败。生产上必须：

1. 用 schema registry 管理 schema 演进，只做向后兼容的变更（加字段可以，改类型不行）。
2. DDL 语句本身要被 CDC 捕获并单独处理，Debezium 会产出 schema change event，下游要能容忍。
3. 大表加列（MySQL 8.0 之前需要重建表）会造成长时间锁表，同步链路积压，要安排低峰期并提前扩 Kafka 分区。

## 监控与容灾

一条 CDC 链路最重要的三个指标：

| 指标 | 含义 | 告警阈值参考 |
|---|---|---|
| lag（延迟） | 源库位点与消费位点的时间差 | 持续 > 60s 告警 |
| 消费位点停滞 | 位点长时间不动 | 5 分钟不动即告警 |
| 数据校验差异 | 抽样比对源库与目标库 | 任何差异都告警 |

延迟告警不能只看 Kafka 的 consumer lag（消息条数），因为 binlog 事件条数和业务量不成比例——一次批量更新的 1000 行会产生 1000 条事件。按时间位点算延迟更准。

数据校验常被忽略但必须做：每天抽 1000 条记录比对源库和目标库的关键字段，差异率超过阈值就阻断下游读流量。这个校验脚本本身也要幂等，避免比对过程中源库在变导致误报。

> 任何"实时同步"都应该假设它会延迟、会断、会重放。下游读到的数据永远要带上"截止到某个时刻"的语义，而不是假设它就是最新。

## 什么时候不该用 CDC

CDC 不是银弹。如果只是每天一次的全量同步到数仓，定时任务加批量抽取更简单；如果下游需要的不是原始变更而是聚合结果，直接在源库做物化视图或者用 Flink 做流式聚合更合理。

判断标准：**下游需要的是"数据副本"还是"业务事件"？** 需要副本就用 CDC，需要业务事件（比如"订单已支付"）就应该在业务层发领域事件。把两者混在一起，会让 CDC 管道里塞满业务语义，最终无法维护。

## 一个最小可用的落地清单

如果明天就要搭一条 CDC 链路，按这个顺序做能避开大部分返工：

1. 确认源库开启了 `binlog_format=ROW` 和 `binlog_row_image=FULL`，并核对 `binlog_expire_logs_seconds` 足够长，否则消费端停机超过过期时间就要重做全量。
2. 给 CDC 单独建一个只读账号，只授 `REPLICATION SLAVE` 和 `REPLICATION CLIENT`，不要用业务账号。
3. 建一张同步位点表或依赖 Kafka 的消费位点提交，明确"重启从哪继续"。
4. 下游写入一律用 upsert，不接受纯 insert。
5. 上线第一天就配好延迟告警和数据比对脚本，不要等出事再补。

## 参考资料

- Martin Kleppmann · Designing Data-Intensive Applications，第 11 章 Stream Processing（变更数据捕获）
- Debezium 官方文档 · Connectors / MySQL Binlog 配置说明
- Canal · 阿里巴巴 MySQL binlog 增量订阅&消费组件（GitHub 项目文档）
- Jay Kreps · The Log: What every software engineer should know about real-time data's unifying abstraction (2013)
