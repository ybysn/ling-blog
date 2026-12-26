---
title: Bellman-Ford、SPFA 与负权环
slug: bellman-ford-spfa
date: 2026-08-13
description: Bellman-Ford 的轮次本质、SPFA 的队列优化与最坏复杂度、负环检测的两种姿势，以及差分约束系统的建模方法。
category: 数据结构与算法
tags: [图论, 最短路径, 算法]
---

「SPFA 已死」这句话在选手之间流传多年，说的是它遇到刻意构造的数据会退回 O(VE) 而超时。可 Dijkstra 有个不可动摇的前提是边权非负，负边一出现就得换工具：逐轮松弛的做法用复杂度换正确性，多跑的那一轮顺便成了负环判据；把一组不等式翻译成图求可行解，则是这套负权最短路最经典的一次跨界应用。三者的复杂度、实现代价与选型边界，这篇一次讲完。

## 为什么需要 Bellman-Ford

Dijkstra 的正确性建立在**边权非负**上：一旦确定某点的距离，就再也不改。负边破坏这个前提——先确定的点可能被后面的负边拉低，路径越长反而可能越短。Bellman-Ford 不做任何「一锤定音」的假设，允许反复松弆，直到所有距离稳定，代价是复杂度从 O(E log V) 变成 O(VE)。

核心操作只有一种：**松弆**（relaxation）。对边 (u, v, w)，若 `dist[u] + w < dist[v]`，就更新 `dist[v] = dist[u] + w`。Bellman-Ford 就是「把所有边松弆一遍」重复 V-1 轮。

```python
def bellman_ford(n, edges, start):
    INF = float('inf')
    dist = [INF] * n
    dist[start] = 0
    for _ in range(n - 1):          # 最多 V-1 轮
        updated = False
        for u, v, w in edges:
            if dist[u] != INF and dist[u] + w < dist[v]:
                dist[v] = dist[u] + w
                updated = True
        if not updated:             # 提前收敛
            break
    return dist
```

为什么恰好是 V-1 轮？最短路径树最多 V-1 条边，即最短路径最多经过 V-1 条边。每一轮松弆至少把「最短路径边数 +1 层」的点确定下来（类似按跳数 BFS 扩散），V-1 轮后所有最短路必然稳定。这个「按跳数扩散」的视角也解释了为什么 Bellman-Ford 天然兼容负边——它不依赖已确定点的不可更新性。

## 负环检测：第 V 轮还在松弆就是有负环

负环（权值和为负的环）是最短路的**致命问题**：绕着负环转一圈距离就变小，转无穷圈距离趋向负无穷，最短路根本不存在。所以负环检测不是可选项，而是 Bellman-Ford 的标准收尾：

```python
def has_negative_cycle(n, edges, dist):
    for u, v, w in edges:
        if dist[u] != float('inf') and dist[u] + w < dist[v]:
            return True
    return False
```

跑完 V-1 轮后再**额外松弆一轮**：如果仍有边能松弆，说明某条最短路径超过了 V-1 条边——唯一可能是路径上存在环且这个环能继续压低距离，即负环。要注意：能被无限松弆的是「负环上及负环可达」的点，其它点的距离即便有负环存在也依然有效。题目问「哪些点距离无意义」时，从负环出发沿反向边标记可达点即可。

另一个实用技巧是**超级源点**：题目要求判全图任意负环而不只是从某源可达的，新建一个虚拟点向所有点连权 0 的边，从它出发跑 Bellman-Ford。这等价于「从任意点出发都试一遍」。

## SPFA：队列优化

Bellman-Ford 的浪费在于：每轮盲目松弆所有边，哪怕上一轮某些点根本没被更新。SPFA（Shortest Path Faster Algorithm）只松弆「上轮刚被更新的点的出边」——只有 dist[u] 变了，u 的出边才可能引发新的松弆。用队列维护这些待处理点：

```python
from collections import deque

def spfa(n, adj, start):
    INF = float('inf')
    dist = [INF] * n
    dist[start] = 0
    in_queue = [False] * n
    cnt = [0] * n                   # 入队次数，用于判负环
    q = deque([start])
    in_queue[start] = True
    while q:
        u = q.popleft()
        in_queue[u] = False
        for v, w in adj[u]:
            if dist[u] + w < dist[v]:
                dist[v] = dist[u] + w
                if not in_queue[v]:
                    cnt[v] += 1
                    if cnt[v] >= n:     # 某点入队 ≥ V 次 ⇒ 有负环
                        return None     # 距离无意义
                    q.append(v)
                    in_queue[v] = True
    return dist
```

判负环的原理：无负环时每个点最多被松弆 V-1 次、入队次数有限；若某点入队达到 V 次，说明它在被反复松弆，路径边数超过 V-1，即存在负环。`in_queue` 标记防止重复入队膨胀队列，这个标记和 BFS 的 visited 语义不同——**点出队后要清除标记**，它只表示「当前在队列里」。

必须泼冷水：SPFA 的**平均**复杂度约 O(kE)（k 是常数，经验上 2 左右），但**最坏仍是 O(VE)**。学术界普遍不把它当独立算法，视作 Bellman-Ford 的队列优化变体（也有教材叫它 Moore 算法）。更糟的是它的性能对数据极度敏感：在特殊构造的网格图或竞赛出题人针对性构造的数据上，SPFA 会退化到 O(VE) 直接超时——竞赛圈流传的「关于 SPFA，它死了」说的就是这回事。没有负边时老实用 Dijkstra；有负边但知道图结构简单时，SPFA 才是候选项。

## 三种算法对比

| 维度 | Dijkstra | Bellman-Ford | SPFA |
|---|---|---|---|
| 负边 | 不支持 | 支持 | 支持 |
| 复杂度 | O(E log V) | O(VE) | 平均 O(kE)，最坏 O(VE) |
| 负环检测 | 不行 | 第 V 轮松弆 | 入队 ≥ V 次 |
| 实现难度 | 堆 + 判重 | 双循环 | 队列 + 判重 + 计数 |
| 数据规模上限（竞赛） | E ≈ 10^6 | VE ≤ 10^7 | 不稳定，看数据 |
| 边列表还是邻接表 | 均可 | 边列表 | 邻接表 |

选型一句话：**没有负边 Dijkstra 优先，有负边 Bellman-Ford 兜底，图规模大且赌数据不卡时 SPFA 抢时间**。

## 差分约束：负权最短路的经典应用

差分约束系统是一组形如 `x_i - x_j ≤ c` 的不等式，求一组满足所有约束的解。把每个变量看成点，每条不等式 `x_i - x_j ≤ c` 看成边 `j → i` 权 c，那么「存在解」等价于「图无负环」，而一组解就是 `x_i = dist(i)`（从超级源点出发）。

正确性来自最短路的**三角不等式**：边 j → i 保证 `dist(i) ≤ dist(j) + c`，移项正好是 `x_i - x_j ≤ c`。跑一遍 Bellman-Ford，若发现负环则无解，否则 dist 数组本身就是一组可行解。

这类问题的难点不在算法而在**建图**：

- `x_i - x_j ≤ c`：加边 j → i，权 c。
- `x_i - x_j ≥ c`：两边乘 -1，转成 `x_j - x_i ≤ -c`，加边 i → j，权 -c。
- `x_i ≤ c`：引入超级源点 0，`x_i - x_0 ≤ c`，即边 0 → i 权 c。

经典例题：n 个人排队，给出若干「a 比 b 至少高多少」的约束求方案；区间约束「前缀和差在一定范围内」求可行分配。套路都是先翻译成差分约束建图，再跑负环检测。负边（约束转化后必然出现负权）正是 Bellman-Ford 的主场。

## 常见坑清单

**坑一：INF 参与松弆。** `dist[u]` 还是 INF 时不能拿它加边权（除非用 `float('inf')`，加负数仍是 INF 不会出错，但 C++ 里 INT_MAX + w 会溢出变成小数，造成灾难）。C++ 实现必须在松弆前判断 `dist[u] != INF`。

**坑二：判负环的位置。** 必须是「V-1 轮之后再跑一轮看能否松弆」，不能在循环中途看到 `updated` 就下结论——中途更新是正常的。SPFA 版则要盯准入队次数。

**坑三：负环≠全图无解。** 有负环时，不可达负环的那些点距离依然正确。题目只问部分点的答案时先确认这些点受不受负环影响，别一刀切全判无解。

**坑四：SPFA 忘记清 in_queue 标记。** 出队不清标记会让后续松弆无法重新入队，静默地漏更新。这个 bug 不报错、样例可能还过，非常隐蔽。

**坑五：把差分约束的不等号方向搞反。** 建图方向和不等式符号的对应关系建议写代码前用一个两点两约束的小例子手推验证，方向反了结果是「补集」，肉眼很难看出来。

## 参考资料

- 《算法导论》第 22.1-22.2 节 · Bellman-Ford 算法与差分约束
- 《算法竞赛入门经典》（刘汝佳）Bellman-Ford 与 SPFA 一章
- 《数据结构、算法与应用》（Sahni）关于松弆与收敛性的讨论
