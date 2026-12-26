---
title: 强连通分量：Kosaraju 与 Tarjan
slug: strongly-connected-components
date: 2026-07-16
description: 强连通分量的定义、Kosaraju 双 DFS 的原理、Tarjan 单次 DFS 的 low 数组，以及缩点建 DAG 的通用套路与 2-SAT 应用。
category: 数据结构与算法
tags: [图论, 强连通分量, 算法]
---

有向图里两两互相可达的点属于同一个强连通分量，把它们各压缩成一个超级点，剩下的图必然无环。这一步缩点是有实际用处的：拓扑序与 DP 这类在有环图上做不了的事，折叠之后就能做。文章给出 SCC 的等价关系定义，对比 Kosaraju 的正反两次 DFS 与 Tarjan 单次 DFS 的 low 数组，再看缩点建 DAG 的标准套路和 2-SAT 应用。

## 强连通与 SCC 的定义

有向图中，若点 u 和 v **互相可达**（u 能到 v，v 也能到 u），则称它们强连通。强连通关系是等价关系（自反、对称、传递），因此能把所有点划分成若干**强连通分量**（SCC）——每个分量内部的点两两强连通，分量之间则不然。

SCC 最有用的性质是**缩点**：把每个 SCC 压缩成一个超级点，分量间的边（去掉分量内部边和重边）构成一个 **DAG**。为什么必然无环？如果缩点后的图还有环，环上的超级点两两可达，那它们本来就该属于同一个分量，矛盾。于是「一般有向图」上做不了的事（拓扑序、DP），缩点后就能做了——这是 SCC 最大的工程意义：**把环状依赖折叠成无环结构**。

典型应用：任务依赖图中有循环依赖，判断「加最少的边/删最少的边使其无环」、传递信息最少消息数（分量内一人知道则全知）、「必经点」分析（分量间桥）。编译器处理模块循环依赖时（TypeScript/ESLint 的循环引用警告），底层就是 SCC 计算。

## Kosaraju：正反两次 DFS

Kosaraju 算法的流程分三步：

1. 在**原图**上做一次 DFS，每个点**完成时**（所有后继递归返回后）压入栈；
2. 将图**反转**（所有边方向取反，得到反图）；
3. 按栈顶到栈底的顺序（即完成时间的**逆序**）在反图上逐个对未访问点做 DFS，每次 DFS 走到的所有点构成一个 SCC。

为什么正确？直觉是：SCC 内部的点在原图和反图里互相可达，转不转置都分不开；而分量 A 到分量 B 有边（A → B）时，转置后变成 B → A。第一次 DFS 的完成顺序保证了「源分量」（DAG 缩点后的入度 0 分量）的点在后完成的栈底附近……准确说，完成时间上「A → B（缩点后）」意味着 A 的完成时间**晚于** B 中至少一个点。按完成时间从晚到早的顺序在反图搜索，恰好把每个分量的「最早完成入口」孤立出来。严格证明见《算法导论》22.5 节，核心不等式是分量间完成时间的单调性。

```python
def kosaraju(adj):
    n = len(adj)
    # 第一次 DFS：记录完成顺序
    visited = [False] * n
    order = []
    for s in range(n):
        if visited[s]:
            continue
        stack = [(s, 0)]               # (点, 邻居迭代下标)
        visited[s] = True
        while stack:
            u, i = stack[-1]
            if i < len(adj[u]):
                stack[-1] = (u, i + 1)
                v = adj[u][i]
                if not visited[v]:
                    visited[v] = True
                    stack.append((v, 0))
            else:
                order.append(u)        # 完成时刻
                stack.pop()

    # 构造反图
    radj = [[] for _ in range(n)]
    for u in range(n):
        for v in adj[u]:
            radj[v].append(u)

    # 反图上按完成时间逆序 DFS
    comp = [-1] * n
    cid = 0
    for u in reversed(order):
        if comp[u] != -1:
            continue
        stack = [u]
        comp[u] = cid
        while stack:
            x = stack.pop()
            for y in radj[x]:
                if comp[y] == -1:
                    comp[y] = cid
                    stack.append(y)
        cid += 1
    return comp, cid       # comp[v] = v 所属分量编号
```

复杂度 O(V + E)：两次 DFS 加一次建反图。显式栈版本代码略长，但避免了 Python 递归深度限制——万级点的链状图会爆递归，这是写 SCC 的第一坑。

## Tarjan：一次 DFS 搞定

Tarjan 算法只做**一次** DFS，同时维护两个数组：

- `dfn[u]`：u 被首次访问的时间戳（发现序）；
- `low[u]`：u 通过「树边下探 + 至多一条返祖边/横叉边」能回到的**最小时间戳**。

当 `low[u] == dfn[u]` 时，u 是它所在 SCC 的**根**（该分量中第一个被访问的点）：此时 u 和它的子树里所有 low ≥ dfn[u] 的点构成一个 SCC，从维护的辅助栈里弹出即可。

```python
def tarjan(adj):
    n = len(adj)
    dfn = [-1] * n
    low = [0] * n
    comp = [-1] * n
    stack, on_stack = [], [False] * n
    timer = 0
    cid = 0

    # 显式栈实现，避开递归深度限制
    for root in range(n):
        if dfn[root] != -1:
            continue
        work = [(root, 0)]
        while work:
            u, pi = work[-1]
            if pi == 0:                 # 首次进入
                dfn[u] = low[u] = timer
                timer += 1
                stack.append(u)
                on_stack[u] = True
            if pi < len(adj[u]):
                work[-1] = (u, pi + 1)
                v = adj[u][pi]
                if dfn[v] == -1:
                    work.append((v, 0))      # 树边，下探
                elif on_stack[v]:
                    # 返祖边 / 指向栈内的横叉边
                    low[u] = min(low[u], dfn[v])
            else:
                # u 的所有邻居处理完，回溯
                work.pop()
                if work:
                    p = work[-1][0]
                    low[p] = min(low[p], low[u])
                if low[u] == dfn[u]:        # u 是分量根，弹栈
                    while True:
                        w = stack.pop()
                        on_stack[w] = False
                        comp[w] = cid
                        if w == u:
                            break
                    cid += 1
    return comp, cid
```

`on_stack` 检查必不可少：low 的更新只允许考虑**仍在栈中**的点（未归属任何分量的点）。指向已经弹出（已归属分量）的点的边不能参与回溯——那条边跨越了分量边界，用它会错误地把两个分量融合。这是 Tarjan 实现里最经典的坑。

两种算法对比：

| 维度 | Kosaraju | Tarjan |
|---|---|---|
| DFS 次数 | 两次（正图 + 反图） | 一次 |
| 需要反图 | 是 | 否 |
| 空间 | 邻接表两份 | 一份 + 显式栈 |
| 实现复杂度 | 直观、好写、好证 | 细节多（low 维护、on_stack） |
| 实践速度 | 稍慢（常数） | 快 |

实际选择：教学或偶尔使用选 Kosaraju（逻辑直白、两次 DFS 各自简单）；追求性能或图很大选 Tarjan（或 Gabow，两者都是单 DFS 框架）。竞赛圈 Tarjan 出场率压倒性领先，因为它和求割点、桥、必经点的 Tarjan 框架一脉相承——学一次框架，解决一族问题。

## 缩点：SCC 的标准用法

求出分量后，把每个分量缩成一个点，分量间的边建到新图（注意去重与否视用途而定，DP 时通常保留重边无妨）：

```python
def condense(adj, comp, n_comp):
    new_adj = [set() for _ in range(n_comp)]
    for u in range(len(adj)):
        for v in adj[u]:
            cu, cv = comp[u], comp[v]
            if cu != cv:
                new_adj[cu].add(cv)      # set 自动去重；DP 需要计数时改 list
    return new_adj
```

缩点后的 DAG 上就可以跑拓扑排序和 DP 了。最经典的一类问题：「在图上传消息，问最少告诉几个人能传遍全图」——答案是**缩点后入度为 0 的分量个数**（每个源分量必须至少一个人知道；分量内一人知道则全知）。对称问题「最少加几条边使全图强连通」答案是 max(入度 0 分量数, 出度 0 分量数)。这类题的套路完全一致：缩点，然后在 DAG 上数源汇。

## 应用：2-SAT

SCC 的一个漂亮应用是 **2-SAT**：每个子句恰好两个文字的合取范式可满足性判定。建模方法：每个布尔变量 x 拆成两个点（x 真、x 假），子句 (a ∨ b) 翻译成两条蕴含边：¬a → b 和 ¬b → a（「a 不成立则必须 b 成立」）。跑一遍 SCC：

- 若 x 和 ¬x 在同一分量里，则**无解**（x 真假都要成立，矛盾）；
- 否则有解，且 x 的取值是「x 真点所在分量的拓扑序**晚于**假点所在分量」时取真（Tarjan 里分量编号是逆拓扑序，编号小 = 拓扑晚，直接比较编号即可）。

相比一般的 SAT（NP 完全），2-SAT 多项式可解，原因正是这个「每子句两文字」的结构让蕴含图成为可 SCC 线性化处理的对象。配置系统（feature 互斥/依赖约束）、排班约束等常建模成 2-SAT，工程上比 MIP 更快更稳。

## 常见坑清单

**坑一：递归爆栈。** 两个算法的 DFS 都可能跑几万层深，Python（默认上限约 1000）和 Java（默认栈深有限）都会炸。必须显式栈或调大递归限制。显式栈版 Tarjan 的「回溯时用 low[u] 更新 low[父]」这一步最容易漏——漏了结果错但不报错。

**坑二：Kosaraju 忘建反图或建错。** 转置图必须把**每条边**反向，无向图场景下这个问题不存在（无向图 SCC 就是连通分量，直接并查集或一次 DFS）。另外第一次 DFS 必须**对每个未访问点都启动**（图不连通时），漏了外层循环部分点根本没进栈。

**坑三：Tarjan 忘检查 on_stack。** 前文已述，用 dfn[v] 而不检查栈内归属，会把已经完结的分量错误地并进来。

**坑四：缩点后遍历原图建新边时用错分量编号比较方向。** Tarjan 的分量编号是**逆拓扑序**（先弹栈的分量编号小，但它拓扑序靠后），Kosaraju 的编号顺序取决于实现。做 DP 前先明确「编号小」对应拓扑前还是拓扑后，反了会把 DAG 反向、DP 转移方向跟着错。稳妥做法：缩点后显式跑一遍拓扑排序，不依赖编号语义。

**坑五：把 SCC 和连通分量混为一谈。** 无向图只有连通分量（并查集即可）；有向图才有「强」连通分量（要互相可达）。题目问「消息能否互相传递」是有向问题，「能否到达」是可达性问题（BFS/DFS 判定即可，不需要 SCC）。语义先分清，算法才不会用错。

## 参考资料

- 《算法导论》第 22.5 节 · 强连通分量（Kosaraju 的正确性证明）
- Tarjan, Depth-First Search and Linear Graph Algorithms（1972，原始论文）
- 《算法竞赛进阶指南》（李煜东）· Tarjan 与缩点、2-SAT
