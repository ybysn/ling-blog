---
title: 单源最短路径：Dijkstra 与优先队列
slug: shortest-path-dijkstra
date: 2026-08-17
description: Dijkstra 的贪心证明、堆优化实现与 O(E log V) 复杂度推导，惰性删除写法、路径还原、记录路径条数与常见坑。
category: 数据结构与算法
tags: [图论, 最短路径, 算法]
seeAlso: [bellman-ford-spfa, floyd-warshall, minimum-spanning-tree, graph-representation-bfs-dfs]
aliases: [Dijkstra, 单源最短路]
---

图上跑一遍就能得到起点到所有点的最短距离，靠的是一条很朴素的判断：还没确定的点里距离最小的那个，它的答案已经是最终答案。这个反证成立的唯一前提是边权非负，图里一旦出现负边，论证就塌掉，得另找能处理负权的算法。这篇给出贪心正确性的完整推导、小根堆加惰性删除的实现、prev 数组还原路径，以及复杂度如何从平方降到 O(E log V)。

## 问题定义与适用范围

单源最短路径（SSSP）：给定起点 s，求 s 到其它所有点的最短距离。Dijkstra 是这个问题在**非负边权**下的标准解法。如果图里有负边，Dijkstra 的正确性就没了（后文专门有一节讲为什么），那要换 Bellman-Ford 或 SPFA。

先明确一点：Dijkstra 处理的是带权图。边权全相同的无权图直接 BFS 就够，Dijkstra 虽然结果正确但是浪费。

## 算法核心：已确定集合 + 贪心

维护两个量：`dist[v]` 是当前已知的 s 到 v 的距离上界（之后还可能变小），`visited` 集合是「距离已最终确定」的点。每轮从**未确定**的点里挑 dist 最小的 u，把 u 标记为确定，然后用 u 的出边松弆邻居：`dist[v] = min(dist[v], dist[u] + w(u,v))`。

正确性取决于一条关键性质：**非负权下，未确定点中 dist 最小的那个，其 dist 已经是最终答案**。反证：设 u 是未确定点中 dist 最小者，若存在更短的实际路径 s → ... → x → ... → u，路径上必有一个仍未确定的中间点 x，且 dist[x] ≤ 实际(s→x) ≤ 实际(s→u) < dist[u]，与 u 的最小性矛盾。这里用到「路径前缀的距离不会超过整条路径的距离」，而这恰恰依赖**边权非负**——有负边时前缀可能更长，整个论证塌掉。这就是 Dijkstra 不容忍负边的根本原因。

朴素实现（每轮线性扫最小 dist）是 O(V²)；用**小根堆**优化成 O((V+E) log V)。邻接矩阵存稠密图 + 朴素版在 V ≤ 3000 时依然实用。

## 堆优化实现（惰性删除）

```python
import heapq

def dijkstra(adj, start):
    n = len(adj)
    INF = float('inf')
    dist = [INF] * n
    dist[start] = 0
    heap = [(0, start)]          # (距离, 点)
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist[u]:           # 过期条目，跳过
            continue
        for v, w in adj[u]:
            nd = d + w
            if nd < dist[v]:
                dist[v] = nd
                prev[v] = u       # 用于还原路径
                heapq.heappush(heap, (nd, v))
    return dist
```

`if d > dist[u]: continue` 这行就是**惰性删除**：一个点可能被多次压堆，每次松弆都压入新条目，旧条目留在堆里不管。弹出时发现 d 大于当前 dist[u]，说明它是过期数据。如果不写这个判断，一个点会被松弆多次，最坏退化到指数级条目数。

另一种写法是「真删除」：用索引堆（indexed priority queue，C++ 的 `priority_queue` 配 `erase` 或手写支持 decrease-key 的堆），每个点在堆里最多一份。工程上惰性删除写起来简单得多，堆里最多 E 条目，复杂度仍是 O(E log E) = O(E log V)（E ≤ V²），所以主流实现都用它。

复杂度小结：每个点最多入堆 deg 次，总条目数 O(E)，每次堆操作 O(log E)，总计 **O(E log E)**，对简单图等价于 O(E log V)。

## 还原路径：prev 数组

只求距离不够时（题目要输出具体路径），记录 `prev[v]`：每次成功松弆 v 时记下「从哪个点松弆的」。到达终点后从终点沿 prev 一路回溯到起点，再反转：

```python
def restore_path(prev, start, target):
    path = []
    v = target
    while v != start:
        path.append(v)
        v = prev[v]
    path.append(start)
    return path[::-1]
```

两个注意点：一是若 `dist[target] == INF`，说明不可达，别去回溯（prev 里是垃圾值）；二是 prev 记录的是**最后一次成功松弆**时的前驱，最终数组恰好对应最短路径树——因为每次松弆都意味着找到了更短的途径，最后一次必然来自最优前驱。

## Dijkstra 不能做什么

| 场景 | 是否可行 | 替代方案 |
|---|---|---|
| 非负边权，求单源 | 是 | — |
| 边权全为 1 | 能但浪费 | BFS，O(V+E) |
| 有负边 | 否 | Bellman-Ford / SPFA |
| 判负环 | 否 | Bellman-Ford 第 V 轮仍松弆 |
| 多源（任意两点间） | 能但 V 次很慢 | Floyd-Warshall |
| 树上距离 | 能但浪费 | LCA + 前缀和 |

负边的经典反例：s → a 权 1，s → b 权 2，b → a 权 -2。真实最短 s→a 是 0（经 b），但 Dijkstra 先确定 a 距离为 1，之后永不再更新（已确定点不再松弆）。遇到这种图，老老实实换 Bellman-Ford。

一个常见误区是把「Dijkstra 求单源」和「Floyd 求多源」当二选一。实际上规模才是决定因素：稀疏图单源用堆优化 Dijkstra，V 很小（≤ 500）且要多源查询用 Floyd，大规模单源多次查询可以对每个源各跑一次 Dijkstra（稀疏时往往仍比 Floyd 的 V³ 划算）。

## 变体与常见坑

**坑一：起点没初始化。** `dist[start] = 0` 忘写，整个算法从 INF 开始松弆，全部点不可达。更隐蔽的是把起点也压进堆（必须压，否则循环不启动），两件事要一起做。

**坑二：堆的比较元组顺序。** 堆里放 `(距离, 点)` 而不是 `(点, 距离)`。Python 堆比较元组按字典序，第一个元素必须是距离，否则弹出的不是最近点。附带一个小坑：若距离相同会比较第二个元素（点编号），要保证点可比较（整数没问题，复杂对象要自己实现比较）。

**坑三：无向图建边漏挂。** 无向图每条边要挂两次。另外**自环**对最短路无影响（松弆 `dist[u] + w ≥ dist[u]`，条件不成立），但**重边**没问题（轻的先松弆赢，重的自然被拒），不需要去重，这点与最小生成树一致。

**坑四：把「点确定顺序」当 BFS 层序。** Dijkstra 确定点的顺序是按 dist 升序，不是按跳数。想按「步数分层」处理得另做 BFS。

**变体一：只求到单个终点。** 可以在弹出终点时提前返回，但**不能在压入终点时返回**——压入时距离还可能继续被松弆变小。

**变体二：记录最短路径条数。** 松弆时同步计数：`nd < dist[v]` 时 `cnt[v] = cnt[u]`（新路径更优，计数重置）；`nd == dist[v]` 时 `cnt[v] += cnt[u]`（等长路径累加）。这是 Dijkstra 与 DP 结合的经典套路，注意取模防溢出。

**变体三：次短路。** 对每个点维护「最短」和「次短」两组 dist，松弆时两个数组都参与比较更新。套路是统一的：状态从 `(点)` 扩展成 `(点, 第几短)`。

## 工程视角

Dijkstra 在真实系统里无处不在：地图导航（OpenStreetMap 生态的 OSRM、Valhalla 都基于 Dijkstra 变体）、路由协议 OSPF（每台路由器对全网拓扑跑 Dijkstra 算最短路径树）。这些系统的共同做法值得注意：它们**不追求理论最优**，而是大量使用双向 Dijkstra（从起点终点同时搜，相遇即停，搜索空间近似减半）和**收缩层级**（Contraction Hierarchies，预处理把图分层，查询快几个数量级）。纯 Dijkstra 在全国路网上要扫上千万点，工程优化才是可用性的关键。

另外提醒数据规模：Python 跑 E = 10^6 的堆优化 Dijkstra 通常要几秒，竞赛或服务端场景考虑换语言或用更省的数据结构；Java 的 `PriorityQueue` 是惰性删除写法的标配（同理必须 `continue` 过期条目）。

## 参考资料

- 《算法导论》第 22.3 节 · Dijkstra 算法
- 《算法（第 4 版）》（Sedgewick）第 4.4 节 · 最短路径
- Fredman & Tarjan, Fibonacci Heaps and Their Uses（decrease-key 的理论改进）
