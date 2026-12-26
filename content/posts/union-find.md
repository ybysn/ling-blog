---
title: 并查集：路径压缩与按秩合并
slug: union-find
date: 2026-08-15
description: 并查集用两个不到十行的优化——路径压缩和按秩合并，把合并与查询做到近似 O(1)，是动态连通性问题的首选结构。
category: 数据结构与算法
tags: [并查集, 数据结构, 算法]
---

不断有「合并」进来，还要随时回答两个点是否已经连通——这类问题只合不拆，每次重新搜索根本撑不住。并查集靠两个几行的优化把单次操作压到近似 O(1)：一个在查找时压平路径，一个在合并时控制树高。这篇讲清两者的原理与复杂度，以及它在岛屿数量、Kruskal 与带权场景下的用法。

## 解决什么问题

给一堆元素和一堆「合并」操作，随时查询**两个元素是否连通**——这就是动态连通性问题。

典型场景：社交网络里判断两人是否可能通过好友链认识、图像处理里判断两个像素是否属于同一连通区域、Kruskal 最小生成树算法里判断加入一条边会不会成环、网络里判断两台机器是否已经连通。这些问题的共性是：**只有合并和查询，没有拆分**。

如果每次查询都做一遍 BFS/DFS，O(n·m) 不可接受。并查集（Union-Find，也叫不相交集合，Disjoint Set Union，简称 DSU）把合并和查询都做到近似 O(1)。

## 基本结构

用一棵树表示一个集合，**根节点就是集合的代表元**。每个元素只存「父节点是谁」：

```python
class UnionFind:
    def __init__(self, n: int):
        self.parent = list(range(n))    # 初始每个元素自成一个集合，父指向自己

    def find(self, x: int) -> int:
        # 找根：沿 parent 往上爬，父指向自己的就是根
        while self.parent[x] != x:
            x = self.parent[x]
        return x

    def union(self, x: int, y: int) -> bool:
        rx, ry = self.find(x), self.find(y)
        if rx == ry:
            return False        # 已在同一集合，合并无效果
        self.parent[rx] = ry    # 把 x 的根挂到 y 的根下面
        return True

    def connected(self, x: int, y: int) -> bool:
        return self.find(x) == self.find(y)
```

判断连通就是看两个元素的根是否相同。合并就是把一个根挂到另一个根下面。

这个朴素实现有个严重问题：**树可能退化成链**。按 `union(1,2), union(2,3), union(3,4)…` 的顺序合并，会得到一条长度为 n 的链，`find` 退化到 O(n)。所有优化都是围绕「让树变矮」展开的。

## 路径压缩

`find` 爬到根的过程中，把沿途节点**直接挂到根上**，下次查询这些节点一步就到：

```python
    def find(self, x: int) -> int:
        root = x
        while self.parent[root] != root:
            root = self.parent[root]          # 第一遍：找到根
        while self.parent[x] != root:
            self.parent[x], x = root, self.parent[x]   # 第二遍：沿途全部指向根
        return root
```

也可以用递归一行写完：

```python
    def find(self, x: int) -> int:
        if self.parent[x] != x:
            self.parent[x] = self.find(self.parent[x])   # 父节点先指向根，再返回
        return self.parent[x]
```

递归版更短，但注意 Python 默认递归深度约 1000，竞赛题数据量大时可能爆栈，迭代版更保险。

路径压缩**不改变树高上界的理论保证**（第一次压缩前树可能已经很高），但它在摊还意义上让后续查询变得极快。一个常见误解是压缩后树变成两层的完美扇形——实际上第二遍循环的写法只把沿途节点指向根，兄弟子树不动，但效果上足够好。

## 按秩合并

另一个正交的优化：合并两棵树时，**把矮的挂到高的下面**，避免树高增长。用「秩」（rank）近似树高（路径压缩后真实树高会变，rank 不再精确，但作为上界仍够用）：

```python
class UnionFind:
    def __init__(self, n: int):
        self.parent = list(range(n))
        self.rank = [0] * n                  # 单节点树高度为 0

    def find(self, x: int) -> int:
        if self.parent[x] != x:
            self.parent[x] = self.find(self.parent[x])
        return self.parent[x]

    def union(self, x: int, y: int) -> bool:
        rx, ry = self.find(x), self.find(y)
        if rx == ry:
            return False
        if self.rank[rx] < self.rank[ry]:
            rx, ry = ry, rx                   # 保证 rx 是秩大的那个
        self.parent[ry] = rx                  # 矮的挂到高的下面
        if self.rank[rx] == self.rank[ry]:
            self.rank[rx] += 1               # 等高合并，树高才 +1
        return True
```

按秩合并的几何直觉：矮树挂到高树下，整体高度不变（被埋没）；等高树合并，高度加一。这样**树高最多 O(log n)**，因为每加一层的条件是两棵等高树合并，元素数量至少翻倍。

「按大小合并」（union by size）是等价的替代方案：把小树挂到大树下，同样保证树高 O(log n)。两者不能同时精确维护，选一个即可。

## 复杂度：阿克曼反函数

两个优化叠加后，单次操作均摊复杂度是 O(α(n))，α 是**阿克曼函数的反函数**。对任何工程和竞赛中可想象的 n（包括远超宇宙原子数的量级），α(n) ≤ 4，实践上就是常数。

| 实现 | find 均摊 | union 均摊 | 说明 |
|---|---|---|---|
| 朴素 | O(n) | O(n) | 可能退化成链 |
| 仅路径压缩 | O(log n) 均摊 | O(log n) | 单用已很快 |
| 仅按秩合并 | O(log n) | O(log n) | 上界严格 |
| 两者叠加 | O(α(n)) | O(α(n)) | 近似常数 |

一个高频考点：**单独使用路径压缩的复杂度是 O(log n) 均摊而非 O(α(n))**，O(α(n)) 的结论需要两者同时使用。工程上只写路径压缩（代码短）完全够用，但要能说清楚理论差别。

## 应用：岛屿数量与 Kruskal

### 岛屿数量（LeetCode 200）

网格里 1 连成一片算一座岛。把每个 1 格子作为元素，与右边、下边的 1 格子合并，最后数「根的个数」——即 `find(i) == i` 的元素数。

```python
def num_islands(grid: list[list[str]]) -> int:
    if not grid:
        return 0
    rows, cols = len(grid), len(grid[0])
    uf = UnionFind(rows * cols)
    for r in range(rows):
        for c in range(cols):
            if grid[r][c] == "1":
                for dr, dc in ((0, 1), (1, 0)):        # 只看右和下，避免重复合并
                    nr, nc = r + dr, c + dc
                    if nr < rows and nc < cols and grid[nr][nc] == "1":
                        uf.union(r * cols + c, nr * cols + nc)
    return sum(
        1 for r in range(rows) for c in range(cols)
        if grid[r][c] == "1" and uf.find(r * cols + c) == r * cols + c
    )
```

这题用 DFS 洪水填充也能做，但 DFS 在超大网格上可能爆栈，且**如果岛屿是动态增加的（1 会变化），DFS 每次都要重算，并查集只做增量合并**。LeetCode 305「岛屿数量 II」就是这种动态场景，只能用并查集。

### Kruskal 最小生成树

把边按权重排序，从小到大尝试加入；**加入前用并查集检查两端点是否已连通**，连通则跳过（会成环），否则合并。树高优化后的并查集让整个算法瓶颈落在排序的 O(E log E) 上，连通性检查几乎免费。

这里 `union` 返回 False 表示「本来就连通」，正好对应「这条边会成环，不要」——接口设计直接服务于算法逻辑。

## 带权并查集

如果还要维护「同一集合内元素之间的关系」，在父指针之外再存一个**到父节点的权值**，路径压缩时把权值沿途累加更新，就是带权并查集（也叫扩展域并查集的另一种形式）。经典题如 LeetCode 399 除法求值：变量之间的比值构成关系，`a/b = 2.0` 表示 a 到 b 有权 2.0，查询即求两点到根的权值之比。

```python
class WeightedUnionFind:
    def __init__(self, n: int):
        self.parent = list(range(n))
        self.weight = [1.0] * n          # weight[x] = x / parent[x]

    def find(self, x: int) -> int:
        if self.parent[x] != x:
            root = self.find(self.parent[x])
            self.weight[x] *= self.weight[self.parent[x]]   # 先更新父，再算自己
            self.parent[x] = root
        return self.parent[x]
```

坑在递归里**更新权值的顺序**：必须先让父节点指向根、拿到父节点到根的正确权值，才能计算自己到根的权值。上面的代码先递归再乘，顺序反了结果就错。

## 常见坑汇总

| 坑 | 后果 | 规避方式 |
|---|---|---|
| union 忘记先 find 根 | 直接挂叶子，集合分裂 | 永远先取两边的根再操作 |
| 判连通用 parent[x] == parent[y] | 父节点相同不等于同根 | 必须 find 到底再比较 |
| 递归 find 爆栈 | Python 数据量大时 RecursionError | 改迭代或提高递归上限 |
| 用完不重置 | 多组测试用例串数据 | 每次 new 一个新实例 |
| 字符串/二维坐标直接当下标 | 越界或哈希退化 | 映射成整数 id 再进并查集 |

其中「二维坐标映射」是最常见的实际工程问题：`(r, c)` 映射成 `r * cols + c`，注意列数用的是**这一行合法的列数**，横向纵向网格列数不一致时（如不规则区域）要统一用最大宽度。

## 参考资料

- 《算法导论》（Introduction to Algorithms）第 21 章：用于不相交集合的数据结构
- Tarjan, R. E. Efficiency of a Good But Not Linear Set Union Algorithm. JACM, 1975
- LeetCode：547. 省份数量、200. 岛屿数量、305. 岛屿数量 II、399. 除法求值
- Competitive Programming 一书 DSU 章节：按大小合并的实现变体
