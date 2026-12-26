---
title: Trie 与 KMP 字符串匹配
slug: trie-and-kmp
date: 2026-08-19
description: Trie 用空间换前缀查询效率，KMP 用失配函数避免回溯，两者是字符串匹配问题的两块基石。
category: 数据结构与算法
tags: [字符串, Trie, KMP]
---

在一大段文本里找一个词，朴素做法是逐位对齐比较，一旦失配就把主串指针退回起点，之前的比对信息全部作废。Trie 与 KMP 从两个方向各解了一半：一个共享前缀省空间，一个利用失配信息省时间。这篇讲清前缀树的结构与空间代价、next 数组怎么推，以及两者的适用边界。

## 字符串匹配的两种思路

在文本里找模式串，朴素做法是把模式串对齐文本每个位置逐字符比较，O(n·m)。它慢在**主串指针不断回退**：比较失败后，主串退回到起点的下一个位置，之前的比较信息全部作废。

两个经典结构分别从不同角度优化这个问题：

| 结构 | 思路 | 擅长 | 单次操作复杂度 |
|---|---|---|---|
| Trie | 空间换时间，把多个模式串的前缀共享存储 | 前缀查询、多模式串集合 | O(L)，L 为查询串长度 |
| KMP | 失配时利用已匹配部分的信息，主串指针不回退 | 单模式串在一大段文本中查找 | O(n + m) |

选择标准很简单：**查询一个词的前缀、判断一堆词有没有公共前缀，用 Trie；在一大篇文章里找一个词的所有出现位置，用 KMP**。两者不互相替代。

## Trie：前缀树

### 结构

Trie 的每个节点代表一个字符串前缀。从根到某节点的路径上经过的字符依次拼接，就是这个节点的前缀。节点本身不存完整字符串，只存「到子节点的边是什么字符」：

```python
class TrieNode:
    def __init__(self):
        self.children = {}          # 字符 -> 子节点
        self.is_end = False         # 是否是一个完整单词的结尾

class Trie:
    def __init__(self):
        self.root = TrieNode()

    def insert(self, word: str) -> None:
        node = self.root
        for ch in word:
            if ch not in node.children:
                node.children[ch] = TrieNode()
            node = node.children[ch]
        node.is_end = True

    def search(self, word: str) -> bool:
        node = self._find(word)
        return node is not None and node.is_end

    def starts_with(self, prefix: str) -> bool:
        return self._find(prefix) is not None

    def _find(self, s: str):
        node = self.root
        for ch in s:
            if ch not in node.children:
                return None
            node = node.children[ch]
        return node
```

插入和查询都是 O(L)：沿路径走一遍，每步一次哈希表查找。注意 `search` 与 `starts_with` 的区别——**必须用 `is_end` 区分「路径存在」和「单词存在」**。插入 `apple` 后，`app` 的路径存在但它不是插入过的单词，`search("app")` 应返回 False 而 `starts_with("app")` 返回 True。这是 Trie 类题的第一大坑。

### 应用：词频统计与前缀提示

Trie 早期就是为词典检索设计的。搜索引擎输入框的联想、代码编辑器的自动补全，底层都可以是 Trie：用户每敲一个字符，从当前节点往下走一步，下面的子树就是所有候选。

一个实用变体是在节点上挂计数：

```python
class CountingNode:
    def __init__(self):
        self.children = {}
        self.pass_count = 0        # 有多少单词经过这个前缀
        self.end_count = 0          # 有多少单词在此结束
```

`pass_count` 在插入时沿途 +1、删除时沿途 -1，查询「以某前缀开头的单词数」时直接读根到该前缀的 `pass_count`，不需要遍历子树统计。

### 空间问题

Trie 的空间开销取决于字符集和共享程度。子节点用数组（如 26 个小写字母定长数组）查找最快但空间浪费大；用哈希表省空间但有常数开销；用有序 map 在两者之间。工程上 Redis、数据库的索引并不直接用裸 Trie，就是这个原因——**字符集大（如 Unicode）时裸 Trie 的内存不可接受**，实际会用双数组 Trie（Double-Array Trie）、FST（Finite State Transducer）等压缩形式。Lucene 的词项索引用的就是 FST。

## KMP：失配不回退

### 核心思想

KMP 的目标是：失配发生时，**主串指针 i 永远不后退**，只有模式串指针 j 调整。j 调到哪里，由模式串自身的结构决定。

观察一个例子，主串 `ABABABC`，模式串 `ABABC`：

```
第 1 趟：
ABABABC
ABABC       → 在第 5 个字符失配（C 对 C 之前是 ABAB 已匹配）
```

失配时已匹配部分是 `ABAB`。它的**最长相等前后缀**是 `AB`（长度 2）。这意味着主串中失配位置前面的 2 个字符，一定等于模式串开头 2 个字符——**不用重新比较，直接把模式串右移到让前缀 `AB` 对上去的位置**，从 j=2 继续。

### next 数组

把「每个位置失配时 j 跳到哪」预处理成数组，就是 next 数组（也叫失配函数、前缀函数）。定义：`next[j]` = 模式串 `[0, j)` 这一段的最长相等前后缀长度。

```python
def build_next(p: str) -> list[int]:
    n = len(p)
    nxt = [0] * n
    k = 0                            # 当前最长相等前后缀长度
    for j in range(1, n):
        while k > 0 and p[j] != p[k]:
            k = nxt[k - 1]           # 失配就沿着 next 链回退
        if p[j] == p[k]:
            k += 1
        nxt[j] = k
    return nxt
```

这段代码本身就是一次「模式串匹配自己」，所以结构和主匹配几乎一致。`while` 里的 `k = nxt[k-1]` 是最难懂的一行：当前后缀延伸失败，就退而求其次，跳到次长的相等前后缀继续尝试，形成一条 next 链。

### 主匹配过程

```python
def kmp_search(s: str, p: str) -> int:
    if not p:
        return 0
    nxt = build_next(p)
    j = 0                            # 模式串指针
    for i in range(len(s)):          # i 只前进
        while j > 0 and s[i] != p[j]:
            j = nxt[j - 1]           # 失配：j 沿 next 链回退
        if s[i] == p[j]:
            j += 1
        if j == len(p):
            return i - len(p) + 1    # 找到
    return -1
```

为什么是 O(n+m)？关键在于**均摊**：i 每轮最多让 j 前进 1，j 每次回退至少 1，所以整个过程中 j 的回退总次数不超过 j 增长的总次数，即不超过 n。加上预处理 O(m)，总计 O(n+m)。

### 手算例子

以 `ABABC` 为例，next 数组逐位计算：

| 位置 | 0 | 1 | 2 | 3 | 4 |
|---|---|---|---|---|---|
| 字符 | A | B | A | B | C |
| next | 0 | 0 | 1 | 2 | 0 |

`ABAB` 的最长相等前后缀是 `AB`（长度 2）；`ABABC` 没有相等前后缀，为 0。手算时对每个前缀，**找首尾能对上的最长公共部分**，从长往短试。建议每次写 KMP 前先用两三个短串手算验证 next 数组，比直接调试高效得多。

## 常见坑

| 坑 | 后果 | 说明 |
|---|---|---|
| search 与 starts_with 混用 | 前缀被误判为单词 | 必须检查 is_end 标记 |
| next 数组下标偏移 | 失配跳转错位，无限循环或漏匹配 | 统一用「next[j] = [0,j) 段的最长相等前后缀」定义，别混用减一版本 |
| 主串指针回退 | 退化成暴力 O(n·m) | KMP 中 i 只增不减，回退的只能是 j |
| build_next 里 while 写成 if | 回退链断掉，结果错误 | 回退可能连续多次，必须 while |
| Trie 不释放节点 | 删除单词后前缀计数错 | 删除要沿途减计数，必要时回收节点 |

next 数组的下标约定是 KMP 最大的混乱源：有的教材定义 `next[j]` 为「失配于位置 j 时跳转到的位置」，有的减一。**看任何 KMP 资料先确认它的定义再套公式**，混用两套定义必然写出错的实现。本文统一用前缀函数版本（LeetCode 周赛主流写法），它不需要减一，边界情况最少。

## 扩展：AC 自动机

Trie 负责「多个模式串」，KMP 负责「失配不回退」，把两者合起来就是 AC 自动机（Aho-Corasick）：把所有模式串建进一棵 Trie，在节点上构建类似 next 的失配指针，就能在 O(n + 模式总长 + 匹配数) 内找出一篇文章中所有模式串的所有出现。它和 KMP 的关系，就像多模式串之于单模式串。敏感词过滤、入侵检测系统的核心匹配引擎大多基于 AC 自动机或其变体。理解了 Trie 和 KMP，AC 自动机只是「Trie 上的 BFS + 失配指针」，公式化程度很高。

## 参考资料

- 《算法导论》（Introduction to Algorithms）第 32 章：字符串匹配
- Knuth, Morris, Pratt. Fast Pattern Matching in Strings. SIAM Journal on Computing, 1977
- LeetCode：208. 实现 Trie、14. 最长公共前缀、28. 找出字符串中第一个匹配项的下标
- 《柔性字符串匹配》（Flexible Pattern Matching in Strings）：AC 自动机与多模式串匹配
