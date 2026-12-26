---
title: 滑动窗口与双指针
slug: sliding-window
date: 2026-08-11
description: 双指针通过单调移动消除冗余比较，把 O(n²) 的枚举优化到 O(n)，滑动窗口是其在连续子数组问题上的固定形态。
category: 数据结构与算法
tags: [滑动窗口, 双指针, 算法]
---

枚举所有子数组是 O(n²)，可很多问题里右边界一旦固定，最优的左边界只会跟着往前走。两个指针各自单调移动，总步数不过 2n。这篇把双指针的几种形态列成表，讲清它的正确性来自「被放弃的组合确实不可能是答案」，再落到滑动窗口的标准写法、求最短的覆盖子串、定长窗口与对撞指针，以及哪些题不能这么用。

## 核心思想：消除冗余

暴力解法枚举所有子数组，O(n²) 起步。但很多问题有一个共同性质：**当右边界固定时，最优的左边界随右边界单调移动**。这时左右两个指针都只会前进，总步数 2n，复杂度 O(n)。

双指针不是一个算法，而是一类「用指针的单调移动代替重复扫描」的技巧。根据两个指针的方向和含义，可以分成几种形态：

| 形态 | 指针关系 | 适用问题 | 代表题目 |
|---|---|---|---|
| 对撞指针 | 一左一右，向中间靠拢 | 有序数组两数之和、回文判断 | 167 两数之和 II |
| 快慢指针 | 同向，不同速 | 原地删除、去重、链表 | 26 删除有序数组重复项 |
| 滑动窗口 | 同向，维护一段区间 | 连续子数组/子串的统计 | 3 无重复字符最长子串 |
| 双序列指针 | 各走各的序列 | 归并、字符串匹配 | 392 判断子序列 |

使用前提必须想清楚：**指针放弃的那些组合，确实不可能是答案**。这是正确性的来源，不是「背模板」。

## 滑动窗口的标准形态

以最长无重复字符子串（LeetCode 3）为例。窗口 `[left, right]` 始终保持「不含重复字符」这一性质：

- right 右移一步，把新字符纳入统计；
- 如果性质被破坏（出现重复），**left 不断右移直到恢复性质**；
- 每步更新答案。

```python
def length_of_longest_substring(s: str) -> int:
    counter = {}
    left = 0
    best = 0
    for right, ch in enumerate(s):
        counter[ch] = counter.get(ch, 0) + 1
        while counter[ch] > 1:            # 性质破坏：ch 重复了
            counter[s[left]] -= 1         # left 右移，吐出最左字符
            left += 1
        best = max(best, right - left + 1)
    return best
```

为什么 left 不需要回退？因为窗口以 right 为右端点时，可行的左边界是一个前缀区间：如果 `[left, right]` 无重复，那么 `[left+1, right]` 也必然无重复（子集）。所以 right 前进时，最优 left 只会不动或右移。**单调性来自「性质的遗传」**。

这套框架可以概括成两行：

```
扩张右端，直到满足/破坏条件；
满足「求最长」时持续收缩左端找更优；满足「求最短」时持续收缩左端直到条件破坏。
```

## 求最短：最小覆盖子串

LeetCode 76 是滑动窗口的顶配题：在 s 中找覆盖 t 所有字符的最短子串。这题求最短，逻辑与求最长正好**镜像**：右端扩张到「窗口满足覆盖」，然后左端尽可能收缩来缩短窗口。

```python
from collections import Counter

def min_window(s: str, t: str) -> str:
    need = Counter(t)
    window = {}
    valid = 0                      # 已满足的字符种类数
    required = len(need)
    left = 0
    best = (float('inf'), 0, 0)    # (长度, 起点, 终点)

    for right, ch in enumerate(s):
        window[ch] = window.get(ch, 0) + 1
        if ch in need and window[ch] == need[ch]:
            valid += 1
        # 窗口满足条件：从左收缩，找当前右端下最短
        while valid == required:
            if right - left + 1 < best[0]:
                best = (right - left + 1, left, right + 1)
            lch = s[left]
            window[lch] -= 1
            if lch in need and window[lch] < need[lch]:
                valid -= 1         # 收缩破坏了条件，停止
            left += 1

    return "" if best[0] == float('inf') else s[best[1]:best[2]]
```

两个实现要点：一是用 `valid` 计数「已凑齐的字符种类」而不是每次比较整个 Counter——**比较整个哈希表是 O(字符集) 的，会拖慢内层循环**；二是收缩时机，「求最短」是满足条件时收缩，「求最长」是不满足时收缩，方向别搞反。

## 定长窗口：平均与中位数

另一类题窗口长度固定为 k，问题变成「每滑一步，如何 O(1) 更新统计量」。

- **和/平均值**：维护窗口和，加进来的加上，离开的减去；
- **最大/最小值**：用单调队列（另文详述），普通删除做不到 O(1)；
- **中位数**：用两个堆或有序结构维护。

```python
def find_max_average(nums: list[int], k: int) -> float:
    window_sum = sum(nums[:k])
    best = window_sum
    for i in range(k, len(nums)):
        window_sum += nums[i] - nums[i - k]     # 进一个出一个，O(1) 更新
        best = max(best, window_sum)
    return best / k
```

定长窗口的坑在于**初始窗口的边界**：先算好前 k 个，循环从 k 开始。新手常见错误是循环从 0 开始且没有先建立完整窗口，导致前几个答案算错。

## 对撞指针：有序数组的两数之和

数组有序时，最小加最大这种「两头夹」的贪心成立：

```python
def two_sum_sorted(numbers: list[int], target: int) -> list[int]:
    left, right = 0, len(numbers) - 1
    while left < right:
        s = numbers[left] + numbers[right]
        if s == target:
            return [left + 1, right + 1]
        if s < target:
            left += 1        # 和太小，只能增大较小端
        else:
            right -= 1       # 和太大，只能减小较大端
    return []
```

每步排除一个候选：`numbers[left] + numbers[right] < target` 时，`numbers[left]` 和右端任何数的和都更小，left 这个位置的所有配对被一次性排除。**每步至少排除一行或一列候选**，总共 n 步。接雨水（LeetCode 42）的双指针解法也属于这一类，靠「左右最大值的较小者决定当前端的水位」这一性质驱动指针移动。

## 什么时候不能用双指针

双指针的本质是**利用单调性剪枝**，问题必须具备「指针放弃的组合不可能更优」的性质。判断方法：把右指针固定，看左指针的最优位置是否随右指针单调。

反例：无序数组的两数之和。固定右端时，左端的最优位置完全无规律，左指针回退可能找到更优解。这种情况下用哈希表（O(n) 时间换 O(n) 空间）是正确方案。

另一个容易误判的场景：**最长递增子序列（LIS）**。子序列不连续，固定右端时左端的选法依赖于具体值而非位置，没有单调性，双指针失效，需要 DP 或贪心加二分。

一个实用的检验习惯：写双指针前先问自己「**left 为什么不用回退？**」能给出基于问题性质的证明（通常是子集遗传或单调贪心），再动手写代码；给不出证明，就换思路，别硬套模板，模板救不了不具备单调性的问题。

## 常见坑

| 坑 | 后果 | 规避方式 |
|---|---|---|
| 求最长/最短时收缩方向写反 | 答案全错 | 最长：不满足才收缩；最短：满足时收缩 |
| 用 if 代替 while 收缩 | 窗口残留非法状态 | 收缩必须 while 循环到底 |
| 每次比较整个 Counter | 内层复杂度 O(字符集) | 用 valid 计数已满足的种类 |
| 无序数据硬套双指针 | 结果错误或超时 | 先确认单调性，无序先排序或换哈希 |
| 定长窗口初始边界错 | 前几个窗口答案错 | 先处理前 k 个再进主循环 |

还要注意 Python 的 `s[left:right]` 切片是 O(k) 的。最小覆盖子串那题如果每步都切片更新答案，会退化成 O(n²)——应该只记录下标，最后切一次。

## 参考资料

- 《算法导论》（Introduction to Algorithms）：第 30 章相关摊还分析思想
- LeetCode：3. 无重复字符的最长子串、76. 最小覆盖子串、209. 长度最小的子数组、42. 接雨水
- 《剑指 Offer》第 2 版：和为 s 的两个数字
