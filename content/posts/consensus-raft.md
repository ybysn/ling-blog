---
title: 共识算法：Raft 与 Paxos
slug: consensus-raft
date: 2026-08-04
description: 共识问题在什么条件下可解，Raft 的选主与日志复制流程，以及与 Multi-Paxos 的关键差异。
category: 系统设计
tags: [共识算法, Raft, 分布式]
---

几个节点对某个值达成一致，之后不许反悔——要求听起来不高，麻烦在于参与者自己会宕机、会失联，而在完全异步的网络里，连「总能得出结论」的确定性算法都已被证明不存在。可行的做法只能是在多数派存活的条件下推进，这也解释了生产集群为何偏爱奇数台机器。这一篇把共识与普通主从复制划清界限，拆开选主、日志复制与选举限制三个子问题，再与 Paxos 一系的做法逐项对照，并补上快照、预投票、线性一致读这些论文没写、实现绕不开的细节。

## 共识要解决什么问题

共识（consensus）的形式定义：n 个节点就**一个值**达成一致，且一旦决定不可更改。听起来简单，难点在于参与的节点自身会出故障：

- **崩溃故障**（crash-recovery）：节点会宕机、失联，恢复后继续参与。Raft/Paxos 处理的这一类。
- **拜占庭故障**：节点可能撒谎、发假消息。需要 BFT 类算法（PBFT 等），复杂度完全不同，区块链场景才用。

FLP 不可能定理（1985）说：异步网络下，只要有一个节点可能崩溃，就不存在**总能**终止的确定性共识算法。绕开的办法是引入随机性或放宽活性：实际算法不追求“绝对终止”，而是“非拜占庭故障占多数时总能进展”。

由此得到共识的实用边界：**N 个节点可以容忍 N/2 - 1 个故障节点（同时过半才能做决定）**。3 台容忍 1 台，5 台容忍 2 台。这也是 etcd/ZooKeeper 集群建议奇数台的原因：偶数台不增加容错能力（4 台和 3 台都只容忍 1 台崩溃后仍过半），反而多花一台的钱。

共识与“主从复制”有本质区别：主从复制在主节点故障后需要人为或外部工具介入选主（脑裂风险），共识算法把这个选主过程本身也做成了容错的。CAP 视角下，共识协议提供的是 CP 语义：少数派分区不可用，保证已提交的数据绝不丢失。

## Raft：为了可理解性而设计

Raft 论文（2013）开宗明义：与 Paxos 等价，但以可理解性为首要设计目标。它把共识拆成三个相对独立的子问题：

**选主（leader election）**。节点三种角色：Leader、Follower、Candidate。任期（term）是逻辑时钟，单调递增。Follower 收不到 Leader 心跳就超时（150~300ms 随机化，避免同时发难），变成 Candidate、自增任期、发起投票。过半票则当选。随机超时是工程上的关键小技巧——所有节点同时竞选会永远分票，随机化让某个节点大概率先醒来一次拿下多数。

**日志复制（log replication）**。所有写请求走 Leader。Leader 追加日志、并行发给所有 Follower、收到过半确认后提交（应用到状态机）并回复客户端，随后在心跳里告知 Follower 提交进度。Raft 的日志有"Append-Only + 前缀一致"性质：日志序号相同则之前全部相同，这是复制正确性的骨架。

**安全性**。选举限制（Election Restriction）：投票者只投给日志至少和自己一样新的 Candidate（比较最后一条日志的 term 和 index）。这保证已提交的日志永远不会被没有它的新 Leader 覆盖——新 Leader 必然持有全部已提交日志。

一个完整的写流程：

```text
Client ──写 "x=5"──▶ Leader
Leader: 本地 append 日志 (term=2, idx=7, x=5)
Leader ──AppendEntries(idx=7)──▶ 所有 Follower（并行）
Follower A: append 成功，回 ACK
Follower B: append 成功，回 ACK
Leader: 收到 2/3 确认（含自己）→ 标记 idx=7 已提交，应用状态机
Leader ──成功──▶ Client
Leader: 下一次心跳携带 commitIndex，Follower 跟着应用状态机
```

注意两个细节：**提交后才回客户端**（避免客户端以为成功但日志将来被回滚）；**Follower 的应用是异步的**（commitIndex 是告知“可以应用”，不是“已经应用”）。

Raft 处理日志不一致的方式很直白：Follower 上多出来的、和 Leader 前缀不匹配的日志，被 Leader 强制覆盖。Leader 对每个 Follower 维护 nextIndex，冲突就回退重发，直到对齐。Raft 论文里还有一条优化（§5.4.2 脚注）：不能通过数副本提交**旧任期**的日志，只能通过提交当前任期的日志间接提交——这是论文里最微妙的部分，多数简化实现会踩。

## Paxos：共识的源头

Paxos（1998 正式发表）通过 Lamport 的经典两阶段：Prepare/Promise 与 Accept/Accepted。一个实例（instance）决定一个值。Basic Paxos 每个值都要走完整两阶段，代价太高；实际系统都用 **Multi-Paxos**：选出一个稳定的 Leader，跳过后续实例的 Prepare 阶段（Leader 用一个更高的提案号批量覆盖），退化成“Leader 复制日志”——形式上已经和 Raft 相当接近。

Raft 与 Multi-Paxos 的关键差异：

| 维度 | Multi-Paxos | Raft |
|---|---|---|
| 强 Leader | 语义上可以换 Leader 日志回退（选主不保证日志完整） | 选举限制保证新 Leader 拥有全部已提交日志 |
| 日志连续性 | 允许日志空洞，靠额外机制补 | 日志连续无空洞，模型简单 |
| 可理解性 | 论文晦涩，正确性证明和实现间有大量空白 | 论文附带证明与 TLA+ 规范，实现路径清晰 |
| Chosen 值确认 | 需要额外一轮确认才知某值已提交 | commitIndex 单调推进，提交点明确 |

历史影响上，Paxos 是谷歌 Chubby（GFS 元数据、BigTable）、Spanner 的基础；Raft 则统治了 etcd、TiKV、Consul、CockroachDB 这一代系统。

## 成员变更与工程要点

静态成员表在运维上是死路：替换故障机器、扩容缩容都要改集群大小，而“用旧共识算法运行新配置”本身需要共识（两个不相交的多数派可能各自做决定——脑裂）。Raft 论文给出**联合一致（joint consensus）**方案：过渡期内新旧配置都要过半，安全过渡。单服务器变更（一次只加减一台）可以走更简单的路径，etcd 实际用的就是这种。

工程上还有论文没展开、实现必须处理的：

- **快照（snapshot）**。日志不能无限增长，定期把状态机快照+截断日志，Follower 落后太多就发快照（InstallSnapshot RPC）。
- **预投票（pre-vote）**。网络分区恢复的节点任期很高但日志落后，凭高任期搅乱集群。Pre-Vote 机制让 Candidate 先试探能否拿到多数票，再真正自增任期，etcd 默认开启。
- **读请求的线性一致**。Leader 直接读可能读到旧值（自己刚上位还没确认权威）。解法：读也走日志（慢）、ReadIndex（确认自己仍是 Leader 后等 apply 到 commitIndex 再读）、或 Lease Read（租约期内直接读，依赖时钟，有风险）。
- **客户端会话与去重**。客户端超时重试可能导致同一命令执行两次，需要客户端生成唯一 ID，Leader 记录最近会话的去重表。

## 小结

共识解决的是“在部分节点失效时，对状态变更达成全局一致的决定”。Raft 用任期、随机超时、日志前缀一致和选举限制四个概念组合出完整协议，把 Multi-Paxos 的隐式约束显式化，代价几乎为零而可理解性大增。选型上，从零实现共识协议的团队应该直接用 Raft（并读 TLA+ 规范），运维上记住过半数是可用性的底线：3 节点集群挂 1 台还能写，挂 2 台连读都要退化为旧数据。

## 参考资料

- Diego Ongaro, John Ousterhout · In Search of an Understandable Consensus Algorithm (USENIX ATC 2014)（Raft 论文）
- Leslie Lamport · The Part-Time Parliament (ACM TOCS, 1998) 与 Paxos Made Simple (2001)
- Fischer, Lynch, Paterson · Impossibility of Distributed Consensus with One Faulty Process (1985)（FLP）
- etcd 官方文档 · Learner、Pre-vote 与 raft 模块实现说明
