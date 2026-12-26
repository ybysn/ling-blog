---
title: 一致性哈希：原理、虚拟节点与实现
slug: consistent-hashing
date: 2026-07-27
description: 哈希环如何把扩容的数据迁移量从全量降到 1/N，虚拟节点解决倾斜问题，附可运行的实现与真实系统对照。
category: 系统设计
tags: [一致性哈希, 分布式, 算法]
---

按取模分片的集群，机器数一变，几乎所有数据都要重新归位：缓存侧表现为集体失效，存储侧则是海量搬迁。把哈希值首尾相接摆成一个环，迁移比例就能压到总数的 N 分之一，代价是环上点太稀时分配极不均匀，得靠虚拟节点补救。这一篇从环的构造讲到 vnode 的均匀性、权重与故障域，附一个可运行的实现，再对照 Dynamo、Cassandra 与 Ceph CRUSH 各自的取舍。最后说清它的能力边界：节点级均衡归它，单个 key 的热点不归它。

## 解决什么问题：朴素取模的灾难

N 台缓存服务器，最简单的分配方案：

```python
server = servers[hash(key) % N]
```

问题是扩缩容时 N 变了，**所有 key 的归属全部重算**。N=3 扩到 4，理论上 3/4 的 key 要搬家；缩容同理。对缓存，搬家意味着缓存全失效、请求洪峰直接砸到数据库；对存储，搬家意味着海量数据迁移。

一致性哈希（Consistent Hashing，Karger 等 1997 年提出）的目标就是把这个迁移量降到 **1/N**：加一台机器，只有 1/N 的 key 换归属；其余 key 一动不动。代价是哈希空间不再均匀（要靠虚拟节点修）。

| 方案 | 扩容迁移量 | 均匀性 | 复杂度 |
|---|---|---|---|
| 哈希取模 hash % N | 接近 100% | 均匀 | 最低 |
| 一致性哈希（裸环） | 1/N | 差（倾斜严重） | 中 |
| 一致性哈希 + 虚拟节点 | 1/N | 好 | 中 |
| 带上限分片（如 CRUSH） | 1/N | 好，可控权重 | 高 |

## 哈希环的构造

一致性哈希把哈希值空间组织成一个环：通常取哈希输出为 64 位整数（MD5/xxHash 取 64 位或 SHA-256 截断），范围 0 ~ 2^64 - 1，首尾相接。

- **机器节点**：对节点名（如 "10.0.0.1:6379"）做哈希，映射到环上一点。
- **数据 key**：对 key 做哈希，也映射到环上一点。
- **归属规则**：key 顺时针找到的第一个节点负责它。环首尾相接，越过 2^64 - 1 回到 0 继续。

为什么这个结构能保证"加机器只动 1/N"：新节点 N 插在环上某点，只**切走顺时针方向到下一个节点之间那一段弧**的数据。这段弧的平均长度是环的 1/N，而环上数据按哈希均匀分布，所以平均 1/N 的 key 换主。其他弧段完全不受影响。

节点故障移除是对称的：它负责的那段弧被顺时针下一个邻居接管，同样只影响 1/N。

```text
哈希环示意（顺时针）：

      Node A (0x1000...)
     /          \
  key1           key3
   |              |
  Node C ———— key2 ———— Node B

key1 顺时针第一个节点是 A → 归 A
key2 顺时针先遇到 B     → 归 B（尽管它离 C 的弧长更短，规则只认顺时针）
```

## 裸环的倾斜问题与虚拟节点

只有 3 个物理节点时，环上三个点的间距随机，可能 70% 的弧长归一个节点——它分到 70% 的流量，数据严重倾斜。节点越少问题越严重，而小集群恰恰是最常见的起步形态。

解法是**虚拟节点（vnode）**：每个物理节点映射到环上几十到几百个点（对"节点名#0"、"节点名#1"……分别哈希）。统计学上，大量虚拟点把弧长差距抹平，数据分布趋向均匀。虚拟节点同时带来三个额外好处：

1. **异构权重**：4 核 16G 的机器放 200 个 vnode，8 核 32G 放 400 个，容量按比例分摊。
2. **故障影响分散**：一台机器挂掉，它的 200 个 vnode 散布全环，被顺时针邻居们各自接管一小段，而不是一个邻居吃下全部 1/N——负载均匀地摊到所有幸存者。
3. **异构负载隔离**：热点 key（某大 V 的粉丝列表）集中在小弧段时，多 vnode 让热点不至于和单点强绑定。

代价是查找要扫 vnode 数量级的表——但 vnode 总数（几百）在工程面前可以忽略，排序后二分即可。Dynamo 论文里每节点 100+ vnode 是起跑线，Cassandra 的默认值更高，实践中宁可多配也别少配。

## 实现：一个可运行的 Python 版本

```python
import bisect
import hashlib

class ConsistentHashRing:
    def __init__(self, replicas=160):
        self.replicas = replicas          # 每个物理节点的虚拟节点数
        self.ring = []                    # 排序的哈希值列表
        self.hash2node = {}               # 哈希值 -> 物理节点

    def _hash(self, s: str) -> int:
        return int.from_bytes(
            hashlib.md5(s.encode()).digest()[:8], 'big')

    def add_node(self, node: str):
        for i in range(self.replicas):
            h = self._hash(f"{node}#{i}")
            self.ring.append(h)
            self.hash2node[h] = node
        self.ring.sort()

    def remove_node(self, node: str):
        for i in range(self.replicas):
            h = self._hash(f"{node}#{i}")
            self.ring.remove(h)
            del self.hash2node[h]

    def get_node(self, key: str) -> str:
        if not self.ring:
            raise RuntimeError("ring is empty")
        h = self._hash(key)
        idx = bisect.bisect_right(self.ring, h)
        if idx == len(self.ring):         # 越过环尾回到起点
            idx = 0
        return self.hash2node[self.ring[idx]]

# 验证迁移比例
ring = ConsistentHashRing()
for n in ["node-a", "node-b", "node-c"]:
    ring.add_node(n)
keys = [f"user:{i}" for i in range(100000)]
before = {k: ring.get_node(k) for k in keys}

ring.add_node("node-d")                  # 扩容一台
moved = sum(1 for k in keys if ring.get_node(k) != before[k])
print(f"moved {moved / len(keys):.1%}")  # 约 25%，即 1/(N+1)
```

跑一下会看到迁移率在 25% 附近（4 台时 1/4），符合理论。把 replicas 调小到 1，能同时观察到倾斜：三个节点分到的 key 数量可能差出两三倍。

生产实现（如 ketama、hashring 库）与这个骨架的差别不大，主要在哈希函数选择（ketama 用 MD5 的一次 digest 切四段，减少哈希调用）和并发控制上。

## 真实系统里的一致性哈希

**Dynamo（2007）**：一致性哈希 + vnode 的经典组合，key 的归属用"偏好列表"（preference list）取顺时针 N 个不同机器，天然获得多副本分布。这是后来 Cassandra、Riak 的蓝本。

**Cassandra**：vnode 数量可配（默认 256，老版本 16 时曾引发数据倾斜事故），vnode 让"换机器"变成"重平衡 vnode"而不是整段弧迁移。

**Memcached 客户端（ketama）**：一致性哈希最早的大规模工业应用。当某台 memcached 挂掉，只有它的 key 落到下一台，缓存雪崩被限制在小范围内。

**Redis Cluster 反而没用一致性哈希**：它用 16384 个固定 slot，key 按 CRC16 % 16384 归 slot，slot 再分配给节点。迁移以 slot 为单位，管理员可控粒度，比 vnode 更显式。两者是同一目标的两种工程实现：哈希环用连续空间 + 随机 vnode，slot 用离散槽位 + 显式分配。CRUSH（Ceph）更进一步，在一致性思想上加权重、故障域层级，把"数据放哪"变成一个可计算的约束求解。

## 使用中的坑

**热点 key 依然存在**。一致性哈希解决"节点级倾斜"，不解决"单个 key 过热"：一个大 key 只能落在一个节点。热点 key 要在业务层拆分（user:123 拆成 user:123:0..9）或加本地缓存，这是哈希方案的天花板。

**副本位置的独立性**。偏好列表取顺时针后 N 个 vnode 时，要保证这 N 个 vnode 属于**不同物理机**（甚至不同机架）——vnode 随机撒在环上，同机重复的概率不可忽略，故障域重叠会让"三副本"实际上只有两台机器。

**客户端与服务端的一致性**。客户端哈希算归属、服务端不校验，两边哈希函数或节点列表不同步时，数据会写错位置。协议里要带版本协商或让服务端重定向（Redis Cluster 的 MOVED）。

**持久数据的再平衡是慢操作**。缓存场景扩容"迁移"就是丢弃（无所谓），存储场景要把数据真正搬走，需要限速（throttle）在线复制，避免重平衡 IO 挤爆线上流量。

## 小结

一致性哈希的核心贡献是把"扩缩容引起全量重哈希"降为"只动 1/N"，手段是把节点和数据放进同一个环形空间、按顺时针定归属。虚拟节点修复均匀性、支持权重、分散故障影响，是必选项而非优化项。选型时记住边界：它管节点级均衡，不管单 key 热点；它管归属计算，不管数据搬运的执行——这两件事都得在它上面另行设计。

## 参考资料

- David Karger 等 · Consistent Hashing and Random Trees (TOCS, 1997)
- Giuseppe DeCandia 等 · Dynamo: Amazon's Highly Available Key-value Store (SOSP 2007)
- Eric Bowers 等关于 ketama 的 libketama 实现（last.fm memcached 客户端）
- Apache Cassandra 文档 · Data Distribution 与 virtual nodes 章节
