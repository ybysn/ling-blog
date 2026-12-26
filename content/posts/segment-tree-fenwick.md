---
title: 线段树与树状数组
slug: segment-tree-fenwick
date: 2026-07-26
description: 线段树和树状数组都把区间信息组织进一棵树上，前者功能全、后者常数小，本文给出实现、对位比较和选型建议。
category: 数据结构与算法
tags: [线段树, 树状数组, 数据结构]
---

改一个位置的值，或者查一段区间的和——朴素做法顾了这头丢那头：改是常数时间、查要扫一遍；前缀和数组正好反过来。线段树和树状数组都想把两头同时压到对数级，一个靠 lowbit 的巧劲，一个靠分治的完整。接下来推导树状数组下标的管辖范围，说明它能维护什么样的信息、线段树与懒标记怎么支持区间更新，再给出两者的对位比较与选型建议。

## 问题：单点更新与区间查询

给一个数组，支持两种操作：把某个位置的值改掉；查询一段区间 `[l, r]` 的和（或最大值）。朴素做法改是 O(1)、查是 O(n)；前缀和数组查是 O(1)、改是 O(n)。两种做法把矛盾推到另一头，都不理想。

线段树和树状数组的目标都是**把更新和查询同时压到 O(log n)**，代价是 O(n) 的额外空间和一点实现复杂度。它们是同一问题的两种答案：

| 维度 | 树状数组 | 线段树 |
|---|---|---|
| 单点更新 | O(log n) | O(log n) |
| 前缀查询 | O(log n) | O(log n) |
| 任意区间查询 | 可拆前缀相减（仅可减信息） | 直接支持 |
| 区间更新 | 需技巧（差分/二阶） | 懒标记天然支持 |
| 维护的信息 | 需可差分（和、异或） | 任意可结合信息 |
| 代码量 | 十几行 | 几十行 |
| 常数 | 小 | 较大 |

## 树状数组：lowbit 的艺术

树状数组（Fenwick Tree）的存储位置经过精心设计：下标 `i` 的节点管辖区间 `(i - lowbit(i), i]`，即从自己往前 lowbit(i) 个元素。lowbit 是「最低位的 1」，即 `i & (-i)`。

```
原始:  a1  a2  a3  a4  a5  a6  a7  a8
树:    c1 = a1
       c2 = a1+a2
       c3 = a3
       c4 = a1+a2+a3+a4
       c5 = a5
       c6 = a5+a6
       c7 = a7
       c8 = a1+...+a8
```

lowbit 决定了节点的高低：`c4`（100₂）管辖 4 个元素，`c6`（110₂）管辖 2 个。这个设计的精妙在于**前缀和分解的唯一性**：求前缀 `[1, x]` 的和，把 x 二进制拆开，每次取掉最低位的 1，对应一个树状数组节点，恰好不重不漏覆盖 `[1, x]`。

```python
class Fenwick:
    def __init__(self, n: int):
        self.n = n
        self.tree = [0] * (n + 1)      # 下标从 1 开始，0 不用

    def update(self, i: int, delta: int) -> None:
        while i <= self.n:
            self.tree[i] += delta
            i += i & (-i)              # 向右上爬：影响所有管辖 i 的祖先

    def query(self, i: int) -> int:    # 前缀和 [1, i]
        s = 0
        while i > 0:
            s += self.tree[i]
            i -= i & (-i)              # 向左上爬：拆掉最低位的 1
        return s

    def range_query(self, l: int, r: int) -> int:
        return self.query(r) - self.query(l - 1)
```

两个循环方向相反，是树状数组最需要记牢的部分：**update 时 `i += lowbit(i)`**（爬向管辖范围更大的祖先），**query 时 `i -= lowbit(i)`**（前缀分解）。方向写反立即死循环或越界。

树状数组要求数组下标从 1 开始——`lowbit(0) = 0`，下标 0 的 update 循环 `i += 0` 永远不动，直接死循环。这是第一大坑。

### 能维护什么信息

`range_query` 用了减法，所以树状数组直接维护的信息必须**可差分**：和、异或（`xor[r] ^ xor[l-1]`）可以；最大值、GCD 这类没有逆运算的不行（求区间 max 无法用两个前缀 max 相减）。要维护 max，得改写树状数组让节点语义变成「该区间的 max」，更新时向下递推重算，写法复杂不少，这种情况直接上线段树更省心。

## 线段树：分治的完全体

线段树把数组建成一棵二叉树，每个节点管一段区间，左右儿子各管一半。功能上完全覆盖树状数组，代价是代码量。

递归版最直观：

```python
class SegmentTree:
    def __init__(self, data: list[int]):
        self.n = len(data)
        self.tree = [0] * (4 * self.n)         # 4n 保证够用
        self._build(data, 1, 0, self.n - 1)

    def _build(self, data, node, lo, hi):
        if lo == hi:
            self.tree[node] = data[lo]
            return
        mid = (lo + hi) // 2
        self._build(data, node * 2, lo, mid)
        self._build(data, node * 2 + 1, mid + 1, hi)
        self.tree[node] = self.tree[node * 2] + self.tree[node * 2 + 1]

    def update(self, index: int, val: int) -> None:
        self._update(index, val, 1, 0, self.n - 1)

    def _update(self, index, val, node, lo, hi):
        if lo == hi:
            self.tree[node] = val
            return
        mid = (lo + hi) // 2
        if index <= mid:
            self._update(index, val, node * 2, lo, mid)
        else:
            self._update(index, val, node * 2 + 1, mid + 1, hi)
        self.tree[node] = self.tree[node * 2] + self.tree[node * 2 + 1]

    def query(self, l: int, r: int) -> int:
        return self._query(l, r, 1, 0, self.n - 1)

    def _query(self, l, r, node, lo, hi):
        if l <= lo and hi <= r:                # 当前区间被完全覆盖
            return self.tree[node]
        mid = (lo + hi) // 2
        if r <= mid:
            return self._query(l, r, node * 2, lo, mid)
        if l > mid:
            return self._query(l, r, node * 2 + 1, mid + 1, hi)
        return (self._query(l, r, node * 2, lo, mid)
                + self._query(l, r, node * 2 + 1, mid + 1, hi))
```

查询的递归逻辑：如果节点区间**完全被查询区间包含**，直接返回该节点的聚合值（O(1) 收下整段）；完全不相交返回 0；部分重叠则下递左右儿子。每层最多有 4 个「部分重叠」节点继续分裂，所以复杂度 O(log n)。

空间开 4n 是安全上界——线段树的树形不保证满二叉，2n 不够，4n 够。

### 懒标记：区间更新的关键

「把区间 `[l, r]` 内每个数都加 v」这种**区间更新**是线段树相对树状数组的决定性优势。逐点更新是 O((r-l+1) log n)，懒标记（lazy propagation）把它降到 O(log n)：

思路是**延迟传宗接代**：更新时如果节点区间被完全覆盖，直接改本节点的聚合值，挂一个「待下发」标记就返回；**不立即更新子树**。等到哪次查询或更新真的需要进入子树，再把标记下发一层。

```python
    def _push_down(self, node, lo, mid, hi):
        if self.lazy[node]:
            add = self.lazy[node]
            for child in (node * 2, node * 2 + 1):
                self.lazy[child] += add
                self.tree[child] += add * (区间长度)
            self.lazy[node] = 0
```

push_down 时机是铁律：**任何要访问子节点的操作，进入前必须先 push_down**。漏掉就是「父节点已加、子节点未加」的脏状态，查询结果错乱。懒标记是把「更新成本推迟到不得不付」的摊还思想，和并查集的路径压缩一脉相承。

## 动态开点与离散化

值域太大（如 10^9）时开不下 4n 数组，两种应对：

- **离散化**：先把所有出现过的下标排序去重映射成 1..m，离线问题标准流程；
- **动态开点**：不预建整棵树，用到哪个节点才创建，按需分配。

动态开点的写法把数组下标换成节点指针或用 map 存子节点，代码更长，但值域无上限，适合在线问题。两者可以结合：先离散化压到 10^5 量级，再普通建树。

## 怎么选

| 场景 | 推荐 |
|---|---|
| 单点改 + 区间和/异或 | 树状数组，短且快 |
| 单点改 + 区间 max/min | 线段树 |
| 区间改 + 区间查 | 线段树 + 懒标记 |
| 前缀信息 + 二分找第 k 小 | 树状数组上二分 |
| 维护复杂结构（矩阵、历史版本） | 线段树变体 |

工程视角的补充：Java 的 `TreeMap` 红黑树和线段树定位不同，前者管单点有序、后者管区间聚合；C++ 没有标准线段树（pb_ds 有部分支持），Python 更要手写。数据库的区间索引、监控系统的滑动窗口聚合（如 Prometheus 的 promql 采样）都能看到线段树思想的变体——**区间分治 + 懒更新**是通用模式，不局限于此数据结构。

## 常见坑

| 坑 | 后果 | 规避方式 |
|---|---|---|
| 树状数组下标从 0 开始 | update 死循环 | 下标一律从 1 起，调用前 i+1 |
| 树状数组 query 方向写反 | 越界或死循环 | update 加 lowbit，query 减 lowbit |
| 线段树数组只开 2n | 大 n 时越界 | 开 4n |
| 懒标记忘 push_down | 子树脏数据，答案错 | 访问子节点前必先下发 |
| 离散化后仍用原下标查询 | 查不到或错位 | 全部下标过同一套映射 |

树状数组部分还有一个隐蔽坑：`range_query(l, r)` 要求 `l >= 1`，且查询语义是前缀差，**信息不可减时（max）不能套用**。另外若操作是「区间加、查单点」，可以转成差分数组建树状数组，update 时只改 l 和 r+1 两处——树状数组的很多高级玩法都基于「把区间操作拆成端点操作」这个转化。

## 参考资料

- 《算法导论》（Introduction to Algorithms）：第 17 章摊还分析（懒标记思想）
- Fenwick, Peter M. A New Data Structure for Cumulative Frequency Tables. Software: Practice and Experience, 1994
- 《算法竞赛进阶指南》第 0x43 节：线段树与懒标记
- LeetCode：307. 区域和检索-数组可修改、315. 计算右侧小于当前元素的个数、699. 掉落的方块
