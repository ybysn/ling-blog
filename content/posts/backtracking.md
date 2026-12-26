---
title: 回溯算法：全排列、子集与剪枝
slug: backtracking
date: 2026-08-07
description: 回溯是带撤销的暴力搜索，框架只有三行，难点在路径表示、选择列表和剪枝条件的设计，本文拆解三类经典题型。
category: 数据结构与算法
tags: [回溯, 搜索, 算法]
---

全排列、子集、组合这三类题的代码长得几乎一样，同一个三行框架套上去都能跑，但去重手段完全不同：一个用 used 数组，一个靠起点参数不回头，一个要先排序才能剪枝。手段混用，题目一换就出错。回溯本质是深度优先遍历一棵决策树，难点从不在递归本身，而在路径怎么表示、选择列表怎么构造、剪枝写在哪一层。

## 回溯是什么

回溯是系统地枚举所有候选解的方法：走一步，递归，然后**撤销这一步**，换下一个候选。它本质是深度优先搜索遍历一棵「决策树」，树的第 i 层表示第 i 个决策位置。

所有回溯题的框架惊人地一致：

```python
def backtrack(路径, 选择列表):
    if 满足结束条件:
        记录结果
        return
    for 选择 in 选择列表:
        做选择              # 修改路径、标记已用
        backtrack(路径, 新选择列表)
        撤销选择            # 恢复现场，这一步是「回溯」二字的来源
```

模板虽然简单，但三类问题——**排列、子集、组合**——的选择列表构造和去重方式各不相同，容易混淆。先看一个对照表：

| 问题 | 决策含义 | 终止条件 | 去重手段 | 元素能否重复使用 |
|---|---|---|---|---|
| 全排列 | 每层选一个还没用的元素 | 路径长度等于 n | used 数组 | 否 |
| 子集 | 每个元素选或不选 | 无需终止，每个节点都是解 | 起点参数控制不回头 | 否 |
| 组合总和 | 每层选一个候选数 | 和等于/超过 target | 起点参数 + 排序剪枝 | 视题目 |

## 全排列：used 数组去重

```python
def permute(nums: list[int]) -> list[list[int]]:
    res, path = [], []
    used = [False] * len(nums)

    def backtrack():
        if len(path) == len(nums):          # 所有位置都填满
            res.append(path[:])             # 注意拷贝，不能 append(path)
            return
        for i in range(len(nums)):
            if used[i]:
                continue
            used[i] = True                 # 做选择
            path.append(nums[i])
            backtrack()
            path.pop()                      # 撤销选择
            used[i] = False

    backtrack()
    return res
```

如果输入含重复元素（如 `[1,1,2]`），要避免产生重复排列。做法是**先排序**，然后加一条剪枝：

```python
if i > 0 and nums[i] == nums[i-1] and not used[i-1]:
    continue        # 同层中跳过重复值：前一个相同元素还没被用过，说明它在这一层被放弃过
```

这个条件是全排列去重中最容易写错的地方。它的含义是：同一层里如果前面的相同元素没被选中（说明它的分支已经搜完），当前的重复元素就不必再搜，整棵子树和刚搜完的完全一样。判断 `used[i-1]` 还是 `not used[i-1]` 取决于剪枝发生在哪一层——建议自己画一棵 `[1,1,2]` 的三叉树，标出每层的 used 状态，比背结论可靠得多。

## 子集：每个节点都是答案

子集问题和排列的本质区别：**不需要走到叶子才记录**，决策树上每个节点都对应一个合法子集。

两种写法。一是「选或不选」的二叉决策：

```python
def subsets(nums: list[int]) -> list[list[int]]:
    res = []

    def backtrack(start, path):
        res.append(path[:])                 # 每个节点都是解，进函数就记录
        for i in range(start, len(nums)):
            path.append(nums[i])            # 从 start 开始，保证子集内下标递增
            backtrack(i + 1, path)
            path.pop()

    backtrack(0, [])
    return res
```

二是位运算枚举，n 个元素对应 2^n 个掩码，第 i 位为 1 表示选第 i 个元素。两种写法生成顺序不同（前者是字典序的 DFS，后者是按二进制值顺序），结果集合一样。

`start` 参数的作用是**保证不回头**：子集 `{2,3}` 只会以 `2,3` 的顺序被生成一次，不会出现 `3,2`。这是组合类问题避免重复的核心手段——**用「下标单调递增」把集合归一化成一个顺序**。

如果要求恰好 k 个元素的组合（LeetCode 77），加一个剪枝：剩余元素不够凑满 k 个时提前返回。这类「还需要多少、还剩多少」的可行性剪枝往往能把搜索空间砍掉一大半。

## 组合总和：排序与剪枝

LeetCode 39/40/47 是回溯加剪枝的递进系列。以「候选数组无重复、每个数可用无限次、找和为 target」为例：

```python
def combination_sum(candidates: list[int], target: int) -> list[list[int]]:
    candidates.sort()                        # 排序是剪枝的前提
    res = []

    def backtrack(start, path, remain):
        if remain == 0:
            res.append(path[:])
            return
        for i in range(start, len(candidates)):
            if candidates[i] > remain:        # 剪枝：后面的更大，全部跳过
                break                        # 用 break 不用 continue，排序后可以整段放弃
            path.append(candidates[i])
            backtrack(i, remain - candidates[i])   # 传 i 不是 i+1：可重复使用
            path.pop()

    backtrack(0, [], target)
    return res
```

三个细节值得咀嚼：

- **先排序**。不排序时 `candidates[i] > remain` 后面可能还有更小的，只能 continue；排序后可以 break，直接放弃整段循环。
- **递归传 i 而不是 i+1**，允许同一元素再次被选。改成 `i + 1` 就是「每个元素只能用一次」的变体（LeetCode 40），一字之差，题目完全不同。
- `remain` 作为参数传递而不是全局变量加加减减，**免掉了撤销操作的一半**——参数天然不可变，回溯时自动「恢复」。

剪枝的价值用数字感受一下：candidates 为 2 到 30 的偶数、target 为 500 时，无剪枝的搜索树节点数以千万计；排序加 break 后往往只剩几千个节点。**剪枝不是可选项，是这类题能否通过的分界线**。

## N 皇后：二维约束的回溯

回溯不限于数组，棋盘类问题的「路径」是逐行落子，「选择列表」是当前行可用的列：

```python
def solve_n_queens(n: int) -> list[list[str]]:
    res = []
    queens = []                              # queens[r] = 第 r 行皇后所在列

    def backtrack(row):
        if row == n:
            board = ['.' * n] * n
            res.append([q_row[:c] + 'Q' + q_row[c+1:]
                        for c, q_row in zip(queens, board)])
            return
        for col in range(n):
            if col in queens:                # 列冲突
                continue
            if any(abs(col - c) == abs(row - r) for r, c in enumerate(queens)):
                continue                     # 对角线冲突：行差等于列差
            queens.append(col)
            backtrack(row + 1)
            queens.pop()

    backtrack(0)
    return res
```

对角线判断的依据：同一条对角线上，行差绝对值等于列差绝对值。一个常见优化是用三个集合（列、主对角线 `r-c`、副对角线 `r+c`）代替逐个检查，把冲突判断降到 O(1)。**同一对角线上的格子 `r-c` 或 `r+c` 是定值**，这是把几何关系编码成集合键的技巧，数独、扫雷类题目也常用。

逐行落子本身就是一个关键剪枝：因为每行恰好一个皇后，问题从 n² 个格子的选择收缩为每行 n 个选择，搜索空间从指数级平方降为 n^n 量级——虽然仍是大数，但比盲目尝试所有格子放置小得多。

## 剪枝的三个层次

回溯题的竞争力全在剪枝上。按强度排列：

| 层次 | 手段 | 例子 |
|---|---|---|
| 去重剪枝 | 排序 + 同层跳过相同值 | 全排列去重的 used 判断 |
| 可行性剪枝 | 违反约束立即返回 | N 皇后冲突检查、剩余数量不足 |
| 最优性剪枝 | 当前已不可能超过已知最优 | 分配问题中剩余和不够就停 |

第三层最典型的场景是「找最大/最小」而非「找全部」的回溯题：维护当前最优答案，一旦部分解加上最乐观估计都赶不上已有最优，整棵子树放弃。这与分支限界法（branch and bound）一脉相承。

## 常见坑

| 坑 | 后果 | 规避方式 |
|---|---|---|
| 结果存引用不拷贝 | 所有结果指向同一空列表 | append(path[:]) 做浅拷贝 |
| 撤销操作漏写或写错位置 | 状态污染，后续分支全错 | 做选择和撤销必须严格对称 |
| 组合去重靠结果集合判重 | 超时，集合比较是 O(k) | 用 start 参数从源头避免重复路径 |
| 排序忘了做就去剪枝 | break 逻辑不成立 | 剪枝依赖有序性，先确认排序 |
| 用全局可变状态传 remain | 撤销逻辑成对出现易漏 | 尽量用不可变参数传递 |

第一坑值得强调：`res.append(path)` 保存的是同一个列表对象的引用，递归返回后 `path.pop()` 会把它清空，最终结果是一堆空列表。这是 Python 回溯题错误率最高的一个点，Java 里对应的是 `new ArrayList<>(path)`。

## 参考资料

- 《算法导论》（Introduction to Algorithms）：DFS 与回溯相关章节
- LeetCode：46/47. 全排列、78/90. 子集、39/40. 组合总和、51. N 皇后
- 《算法竞赛进阶指南》：搜索与剪枝章节
