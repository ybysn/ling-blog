---
title: 跳表：原理、复杂度与实现
slug: skip-list
date: 2026-07-30
description: 跳表用概率化多层链表做到 O(log n) 查找，实现比平衡树简单得多，Redis 与 LevelDB 都采用它。
category: 数据结构与算法
tags: [跳表, 数据结构, Redis]
---

有序数组查找快但插入要搬移，链表插入快却只能一步步走，平衡树两头都兼顾，代价是旋转和变色的实现复杂度。跳表的办法是给链表加几层稀疏的「高速公路」，节点升到第几层由抛硬币决定。这篇解释期望层高为什么是 2、查找代价为何是 O(log n)、层数上限如何锁住最坏情况，以及 Redis 与 LevelDB 为什么选它。

## 跳表解决什么问题

有序数据的经典操作——查找、插入、删除、范围查询——用有序数组二分能做到 O(log n) 查找，但插入删除要整体搬移，O(n)。链表插入删除 O(1)，但只能顺序扫，查找 O(n)。平衡二叉搜索树两头都做到 O(log n)，代价是实现复杂：旋转、变色、平衡因子，代码量和出错率都高。

跳表（Skip List）的回答是：**既然链表慢在只能一步步走，那就给它加几层「高速公路」**。底层是完整链表，上层每层是下层的一个稀疏子集，越往上节点越少。查找时从最高层起步，走不动了就下一层，像走楼梯逐层逼近目标。

```
Level 3:  1 ------------------------------> 50
Level 2:  1 ---------> 20 ----------------> 50
Level 1:  1 ----> 12 -> 20 --------> 38 --> 50
Level 0:  1 -> 5 -> 12 -> 20 -> 30 -> 38 -> 50
```

查 38：从 L3 的 1 出发，下一个是 50 太大，降到 L2；下一个 20，走到 20；下一个 50 太大，降到 L1；下一个 38，命中。全程 4 步，而单层链表要走 5 步。数据量大时差距是数量级的。

## 查找的复杂度为什么是 O(log n)

跳表没有强制平衡规则，节点出现在第几层是**抛硬币决定的**：插入新节点时，先放进第 0 层，然后不断抛硬币，正面就升一层，直到抛出反面。于是每个节点在第 1 层出现的概率是 1/2，第 2 层是 1/4，第 k 层是 1/2^k。

层数分布是几何分布，期望层高是 2。第 k 层的期望节点数是 n/2^k，**相邻层的节点数期望减半**——这和二叉树每层节点数翻倍的形态是对偶的，所以查找路径的期望长度是 O(log n)。

严格的分析（Pugh 的原始论文）证明了期望搜索代价是 1/log 2 · log n + O(1)，即约 1.44 log₂n 次比较。这是期望值而非最坏保证：极小概率下所有硬币都是正面，某个节点升到很高层，树高失控。工程上**给层数设硬上限**（如 Redis 的 32 层，LevelDB 的 12 层），把最坏情况锁死。

| 维度 | 跳表 | 平衡 BST（AVL/红黑） |
|---|---|---|
| 查找 | O(log n) 期望 | O(log n) 最坏 |
| 插入删除 | O(log n) 期望 | O(log n) 最坏 |
| 实现难度 | 低，无旋转 | 高，旋转/变色 |
| 范围查询 | 天然顺序遍历 | 中序遍历 |
| 并发友好 | 局部加锁即可 | 旋转影响全局 |
| 空间 | O(n)，平均 2 个指针/节点 | O(n) |

## 插入与删除

查找确定了位置，插入只需两步：**确定层数，逐层接入前驱**。

```python
import random

MAX_LEVEL = 32
P = 0.5                        # 升层概率

class Node:
    __slots__ = ("val", "forward")
    def __init__(self, val: int, level: int):
        self.val = val
        self.forward = [None] * level        # forward[i] 指向第 i 层的下一个节点

class Skiplist:
    def __init__(self):
        self.head = Node(-1, MAX_LEVEL)
        self.level = 1                       # 当前有效最高层

    def _random_level(self) -> int:
        lv = 1
        while lv < MAX_LEVEL and random.random() < P:
            lv += 1
        return lv

    def search(self, target: int) -> bool:
        node = self.head
        for i in range(self.level - 1, -1, -1):      # 从高层往低层走
            while node.forward[i] and node.forward[i].val < target:
                node = node.forward[i]               # 沿本层前进
        node = node.forward[0]                        # 降到底层后再走一步
        return node is not None and node.val == target

    def insert(self, num: int) -> None:
        update = [self.head] * MAX_LEVEL              # 记录每层的前驱
        node = self.head
        for i in range(self.level - 1, -1, -1):
            while node.forward[i] and node.forward[i].val < num:
                node = node.forward[i]
            update[i] = node                          # 第 i 层待接位置的前驱
        lv = self._random_level()
        if lv > self.level:
            for i in range(self.level, lv):           # 新增的层，前驱都是 head
                update[i] = self.head
            self.level = lv
        new = Node(num, lv)
        for i in range(lv):                           # 逐层接前驱的后继
            new.forward[i] = update[i].forward[i]
            update[i].forward[i] = new

    def erase(self, num: int) -> bool:
        update = [None] * MAX_LEVEL
        node = self.head
        for i in range(self.level - 1, -1, -1):
            while node.forward[i] and node.forward[i].val < num:
                node = node.forward[i]
            update[i] = node
        node = node.forward[0]
        if node is None or node.val != num:
            return False
        for i in range(self.level):                   # 每层摘除
            if update[i].forward[i] is node:
                update[i].forward[i] = node.forward[i]
        while self.level > 1 and self.head.forward[self.level - 1] is None:
            self.level -= 1                           # 顶层空了就降层
        return True
```

`update` 数组是关键：查找过程中顺手记下每层的前驱，插入删除都在这些位置改指针，**与链表插入完全同构，只是做多层**。

删除时注意层数收缩：最高层空了要 `self.level -= 1`，否则查找会白走空层。不收缩功能上正确，但留下大量空层会让高层遍历变成无效跳转。

两个实现细节：一是 `random.random() < P` 的抛硬币用**独立的**随机数——用系统时间做种子要小心并发场景；二是 Redis 的随机层数生成是幂等安全的（`zslRandomLevel`），实现基本就是上面的循环。

## Redis 为什么选跳表

Redis 的有序集合（sorted set）底层用「跳表 + 哈希表」双结构：跳表负责按 score 的有序遍历和范围操作，哈希表负责 O(1) 的成员查找。作者 antirez 在邮件列表里解释过选择跳表而非平衡树的原因：

- **实现简单**，内存可控（节点按需分层，稀疏节省）；
- **范围查询友好**，ZRANGEBYSCORE 类命令找到起点后沿底层链表顺序走即可；
- **实现调优灵活**，P 值和最大层数都可调。

对照红黑树：范围查询要走中序遍历，回溯父指针，代码复杂；并发场景下平衡树的旋转会影响多个节点，跳表只改局部指针，**锁粒度更细**。LevelDB 的 MemTable、Google 的 btree 兼容场景之外的许多工业组件，选跳表的逻辑大同小异：**期望 O(log n) 够用，换取简单性和可维护性**。

一个值得注意的数字：Redis 跳表的 P 是 0.25（不是直觉上的 0.5），即每层升格概率 1/4。这样平均每节点指针数约 1.33 个（1/(1-P) - 1），比 P=0.5 时的 1 个多一点，换来的是层数分布更扁平、高层更稀疏，**查找时跨层下降的次数更少、单层前进次数也更少**——用一点空间换时间的精细调优。这也说明跳表的参数不是教条，是可调的工程旋钮。

## 空间与常数因子

跳表的空间是 O(n)，但常数取决于 P：每节点平均指针数是 1/(1-P)。P=0.5 时是 2 个，P=0.25 时约 1.33 个。指针本身占内存（每条 8 字节），海量节点时这个差异显著。

实际查找的常数因子也值得了解：期望比较次数约 1.44 log₂n，比红黑树的 2 log₂n 左右略差也略好取决于具体分布，但同数量级。**跳表的性能特征与红黑树可比，差异通常不是选型的决定因素，简单性才是**。

## 常见坑

| 坑 | 后果 | 规避方式 |
|---|---|---|
| update 数组只记有效层 | 新增层接入失败，丢节点 | 数组开 MAX_LEVEL 大小，新层前驱填 head |
| 删除不降层 | 高层残留空跳转 | 顶层空则 level -= 1 |
| 层数上限太小 | 大数据量退化 | 按 log_{1/P}(n) 估算，Redis 32 层足够亿级 |
| 抛硬币概率写错 | 期望高度偏离，性能下降 | 独立随机源，概率用变量管理 |
| 并发插入不锁 | 指针竞态，链表断裂 | 局部锁或 CAS（见下） |

并发跳表是进阶话题：Java 的 `ConcurrentSkipListMap` 用 CAS 无锁插入——先把新节点底层指针 CAS 接入，再逐层挂高层的指针，任意时刻读线程看到的都是一致链表。这比无锁平衡树简单一个量级，正是「跳表的简单性在并发下被放大」的例证。

## 参考资料

- Pugh, William. Skip Lists: A Probabilistic Alternative to Balanced Trees. Communications of the ACM, 1990
- Redis 源码 t_zset.c：zskiplist 实现（zslRandomLevel、zslInsert）
- LevelDB 源码 db/skiplist.h：带内存屏障的并发跳表
- Java 官方文档：ConcurrentSkipListMap
