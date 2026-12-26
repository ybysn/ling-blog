---
title: 链表题型的四个套路
slug: linked-list-patterns
date: 2026-08-23
description: 链表题看似千变万化，实际就四个套路：虚拟头节点、双指针、原地反转与递归拆解，本文逐一拆开讲透。
category: 数据结构与算法
tags: [链表, 数据结构, 算法]
---

链表只能靠指针一个个节点往下走，一次写错就会丢节点、连成环，所以它是最容易写错的数据结构。但题型其实高度模式化：虚拟头节点、快慢双指针、原地反转、递归拆解，四类覆盖了绝大多数题目。哪道题该落到哪一类、边界为什么总在这里出错，是下面要一类类交代的事。

## 为什么链表题需要套路

链表是最简单的动态结构，但也最容易写错。原因在于它没有随机访问能力，所有操作都要靠指针一点点爬，稍不注意就会断链、成环、丢节点。

好消息是：链表的题型高度模式化。90% 的链表题都落在四个套路里——**虚拟头节点**、**快慢双指针**、**反转链表**、**递归与拆分**。套路本身不难，难的是知道每类题该套哪个，以及边界条件怎么处理。

| 套路 | 解决的问题 | 代表题目 |
|---|---|---|
| 虚拟头节点 | 头节点可能被删/被换 | 203 移除链表元素、21 合并有序链表 |
| 快慢双指针 | 中点、环、倒数第 k 个 | 876 链表中点、141/142 环检测 |
| 局部反转 | 整条或一段反转 | 206 反转链表、92 反转区间 |
| 递归拆分 | 合并、交换、重排 | 24 两两交换、148 排序链表 |

## 套路一：虚拟头节点

链表操作最烦的情况是**头节点本身要变**：删除头节点、把两条链表接成一条新的、头节点被交换走。这些情况下「返回值不确定是哪个节点」，代码里到处是 `if head is None` 的特判。

虚拟头节点（dummy node）的思路：造一个假头节点指向真正的头，所有操作从 dummy 开始，最后返回 `dummy.next`。

```python
class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

def remove_elements(head: ListNode, val: int) -> ListNode:
    dummy = ListNode(0, head)
    prev = dummy
    while prev.next:
        if prev.next.val == val:
            prev.next = prev.next.next    # 删除，prev 不动，连续相等也能处理
        else:
            prev = prev.next
    return dummy.next
```

如果没有 dummy，删除头节点就要单独写 `while head and head.val == val: head = head.next`，删除中间节点又是另一套逻辑。有了 dummy，**头节点不再特殊**，删除任何位置的节点统一为「改前驱的 next 指针」。

两个细节：一是 dummy 的 val 永远不会被用到，填什么都行；二是操作完成后返回的一定是 `dummy.next` 而不是 head——head 可能已经被删了。

## 套路二：快慢双指针

### 找中点

快指针每次走两步、慢指针每次走一步，快指针到尾时慢指针正好在中点：

```python
def middle_node(head: ListNode) -> ListNode:
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    return slow
```

注意 `while fast and fast.next` 这个条件必须两个都判：偶数长度时 fast 最后停在 None，奇数长度时停在尾节点，漏判任何一个都会在最后一步空指针。返回的 slow 在偶数长度时是**中间偏右**的节点（如 `[1,2,3,4]` 返回 3），如果归并排序需要「中间偏左」做断点，要在 fast 进入最后一轮前停下来，写法上差一个 `fast.next.next` 的判断，这是高频出错点。

### 环检测：Floyd 判圈

快慢指针相遇说明有环，这是 Floyd 判圈算法。更进一步——**找环的入口**：相遇后把一个指针放回 head，两个指针同速前进，再次相遇处就是入口。

```python
def detect_cycle(head: ListNode) -> ListNode:
    slow = fast = head
    while fast and fast.next:
        slow, fast = slow.next, fast.next.next
        if slow is fast:                     # 相遇，有环
            p = head
            while p is not slow:
                p, slow = p.next, slow.next
            return p                         # 环入口
    return None                              # 无环
```

原理可以推导：设头到环入口距离为 a，入口到相遇点为 b，相遇点回到入口为 c。快指针走的路程是慢指针的两倍：`a + b + n(b + c) = 2(a + b)`，整理得 `a = c + (n-1)(b+c)`。即从头节点走 a 步，等价于从相遇点绕若干圈后走 c 步，两者一定在入口相遇。

### 倒数第 k 个

也是双指针：先让 fast 走 k 步，再让两个指针同速走，fast 到尾时 slow 就是倒数第 k+1 个节点（方便做删除）。**坑在 k 可能大于链表长度**，fast 先走的循环里要判空提前返回。

## 套路三：反转链表

反转是链表操作的核心积木，必须闭眼能写。迭代三行指针操作：

```python
def reverse_list(head: ListNode) -> ListNode:
    prev, cur = None, head
    while cur:
        nxt = cur.next        # 1. 先存后继，不然断链
        cur.next = prev        # 2. 反指
        prev, cur = cur, nxt   # 3. 整体后移
    return prev
```

顺序不能乱：必须先保存 `cur.next` 再改指针，否则后继丢失。最后返回 `prev`，不是 cur——循环结束时 cur 是 None。

区间反转（LeetCode 92）在此基础上加定位：先走到待反转区间的前一个节点，把区间头接到虚拟头下，反转固定长度后再把三段接回去。这种「**定位 → 反转 → 接回**」的写法错误率极高，建议在纸上画三个阶段的指针图，而不是凭脑内想象。

另一类技巧是**头插法**：不真正反转指针，而是把节点逐个摘下来插到新链表头部。k 个一组反转（LeetCode 25）用头插法写比整体反转再拼接更不容易错。

## 套路四：递归拆分

链表天然适合递归：「处理头节点 + 剩余部分交给下一层」。合并两个有序链表的递归写法只有几行：

```python
def merge_two(l1: ListNode, l2: ListNode) -> ListNode:
    if not l1: return l2
    if not l2: return l1
    if l1.val <= l2.val:
        l1.next = merge_two(l1.next, l2)
        return l1
    else:
        l2.next = merge_two(l2.next, l1)
        return l2
```

递归的代价是 O(n) 调用栈。链表长度可控、上万以内时没问题；生产环境的长链表（如百万节点的消息队列链）用迭代版更安全。

排序链表（LeetCode 148，要求 O(n log n)）是套路的大合成：**找中点 → 断开 → 递归排两边 → 合并**。这题把「中点」「合并」两个积木拼起来，是检验链表功力的好题。唯一新增的动作是断链：找到中点后要把 `slow.next` 置为 None 并保存后半段的头，忘记断链会直接死循环。

两两交换节点（LeetCode 24）建议画图写迭代：保存三个引用（前驱、当前、后继），改两组指针，前驱前进两步。纯递归写法 `swap(a, b)` 虽短，但面试时画不出指针图说明你只是背了下来。

## 组合应用：重排链表

LeetCode 143 把三个套路串起来：给定 `L0→L1→…→Ln`，重排为 `L0→Ln→L1→Ln-1…`。

三步走：

1. 快慢指针找中点，断成前后两半；
2. 反转后半段；
3. 双指针交替归并两半。

```python
def reorder_list(head: ListNode) -> None:
    if not head or not head.next:
        return
    # 1. 找中点并断开
    slow, fast = head, head.next
    while fast and fast.next:
        slow, fast = slow.next, fast.next.next
    second = slow.next
    slow.next = None
    # 2. 反转后半段
    prev = None
    while second:
        second.next, prev, second = prev, second, second.next
    # 3. 交替合并
    first, second = head, prev
    while second:
        f_nxt, s_nxt = first.next, second.next
        first.next = second
        second.next = f_nxt
        first, second = f_nxt, s_nxt
```

这题的价值在于：单独每一步都是前面讲的套路，但**步骤之间的衔接处**（断链、反转后的头、合并时谁先谁后）全是容易错的地方。能独立写对这题，链表常规题基本过关。

## 常见坑与清单

| 坑 | 症状 | 规避方式 |
|---|---|---|
| 修改指针前没保存 next | 后继丢失、断链 | 每次改指针前先把要用的引用存下来 |
| 忘记断链 | 归并/排序时死循环 | 分割后显式把前半段尾.next 置 None |
| 边界只判 head 不判 head.next | 访问 head.next.next 崩溃 | 涉及两步跳跃先想空链表和单节点 |
| 快慢指针起点不一致 | 中点偏移一步 | 起点和条件配套，跑 [1,2] [1,2,3] 验证 |
| 递归无终止保护 | 长链表栈溢出 | 生产代码优先迭代 |

一个实用习惯：**写完必跑三个用例——空链表、单节点、两节点**。90% 的链表 bug 都藏在这三种长度里，尤其是两节点，它最容易暴露「走两步」和「走一步」条件判断的错误。

## 参考资料

- 《算法导论》（Introduction to Algorithms）第 10 章：链表与指针实现
- LeetCode：206. 反转链表、141/142. 环形链表、148. 排序链表、143. 重排链表
- 《剑指 Offer》第 2 版：链表章节
