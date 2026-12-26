---
title: 二分查找的边界：四种写法与常见坑
slug: binary-search-boundaries
date: 2026-09-06
description: 闭区间、左闭右开、找下界、找上界，四种二分写法到底怎么区分？循环不变量怎么定，mid 溢出和死循环怎么避免。
category: 数据结构与算法
tags: [二分查找, 算法, 数据结构]
---

想法简单、实现总差一位，是二分查找给人的固定印象。错的地方很少是思路，而是区间取开还是取闭、循环条件写什么、边界该不该加一，这几行没定死。这篇把四种常用写法并排摆开，各自钉住一条循环不变量，再逐条点出中点计算溢出、卡在死循环、初值与判据不匹配这类现场高发的坑，顺带覆盖旋转数组与浮点场景。

## 二分的前提

二分查找只对**有序序列**（或单调性可判定的序列）有效。严格来说需要的不是「数组有序」，而是「存在一个谓词，在序列上单调」——`false false ... false true true ... true`，我们要找这个分界点。

这个抽象比「有序数组找目标值」有用得多。比如「求平方根」「求第一个满足条件的值」「最小化最大值」都可以套进去。

二分容易写错，**根源是「边界」和「循环不变量」没定清楚**。下面四种写法覆盖了绝大多数场景。

## 写法一：闭区间 `[left, right]`

这是教科书版。循环条件是 `left <= right`，因为区间非空时 `left` 可以等于 `right`。

```java
int binarySearch(int[] nums, int target) {
    int left = 0, right = nums.length - 1;    // 搜索区间 [left, right]
    while (left <= right) {                   // 区间非空时继续
        int mid = left + (right - left) / 2;  // 防溢出
        if (nums[mid] == target) return mid;
        if (nums[mid] < target) {
            left = mid + 1;                   // mid 已排除
        } else {
            right = mid - 1;                  // mid 已排除
        }
    }
    return -1;
}
```

**循环不变量**：搜索区间是 `[left, right]`，且 `nums[left..right]` 可能包含目标。

关键点：`nums[mid]` 已经比较过了，所以更新边界时**必须 ±1**，否则 `mid` 会被重复纳入区间，可能导致死循环。

## 写法二：左闭右开 `[left, right)`

`right` 初始为 `nums.length`，循环条件变成 `left < right`。这种写法更适合「查找插入位置」这类返回下标的场景。

```java
int lowerBound(int[] nums, int target) {
    int left = 0, right = nums.length;        // 搜索区间 [left, right)
    while (left < right) {
        int mid = left + (right - left) / 2;
        if (nums[mid] < target) {
            left = mid + 1;
        } else {
            right = mid;                      // mid 可能是答案，保留
        }
    }
    return left;                              // 第一个 >= target 的位置
}
```

**循环不变量**：`[left, right)` 是候选区间，`right` 本身不在区间内。

`right = mid` 而不是 `mid - 1`，因为 `mid` 位置的值满足「`>= target`」，它**可能是答案**，不能排除。这正是「找下界」和「找某个确定值」的区别。

## 写法三：找下界（第一个 ≥ target）

上面的 `lowerBound` 就是。它返回的是 `target` 应该插入的位置，等价于 `std::lower_bound`。

行为对照：

| 数组 | target | lowerBound 返回值 | 含义 |
|---|---|---|---|
| [1,2,2,2,5] | 2 | 1 | 第一个 2 |
| [1,2,2,2,5] | 3 | 4 | 插入位置 |
| [1,2,2,2,5] | 6 | 5 | 末尾 |
| [1,2,2,2,5] | 0 | 0 | 开头 |

## 写法四：找上界（第一个 > target）

只要把判断条件从 `<` 改成 `<=`：

```java
int upperBound(int[] nums, int target) {
    int left = 0, right = nums.length;
    while (left < right) {
        int mid = left + (right - left) / 2;
        if (nums[mid] <= target) {            // 注意这里是 <=
            left = mid + 1;
        } else {
            right = mid;
        }
    }
    return left;                              // 第一个 > target 的位置
}
```

有了下界和上界，**统计 target 出现次数**就变成 `upperBound - lowerBound`，不用再写一遍「左右扩散」。这是最实用的一个组合。

```java
int count(int[] nums, int target) {
    return upperBound(nums, target) - lowerBound(nums, target);
}
```

## 统一记忆：`<` 还是 `<=`

四种写法其实只差两个选择：

| 写法 | 循环条件 | 边界更新 | 返回值 |
|---|---|---|---|
| 闭区间找值 | `left <= right` | `mid ± 1` | 命中返回 mid，否则 -1 |
| 左闭右开找下界 | `left < right` | `right = mid` | `left` |
| 左闭右开找上界 | `left < right` | `left = mid + 1` | `left` |

**一个统一的判断口诀**：看「`mid` 这个位置有没有被排除」——

- 如果 `nums[mid]` 已经被判定「不可能是答案」，就 `mid ± 1`；
- 如果 `nums[mid]` 仍可能是答案，就保留它（`right = mid`）。

配套的记忆是：**循环条件要和区间定义一致**。`[left, right]` 配 `left <= right`，`[left, right)` 配 `left < right`。混用必然出错。

## 常见坑

### 坑 1：`mid` 计算溢出

```java
int mid = (left + right) / 2;              // 错：left+right 可能溢出
int mid = left + (right - left) / 2;       // 对
int mid = (left + right) >>> 1;            // 对（Java，无符号右移）
```

`left + right` 在 `left` 和 `right` 都接近 `Integer.MAX_VALUE` 时会溢出成负数，导致 `mid` 为负，数组越界。**这个 bug 在 JDK 的 `Arrays.binarySearch` 里存在了十几年**，直到 2006 年才被修复。Python/Go 里整数不会溢出（Python 是任意精度，Go 的 int 是 64 位，但要小心超大数组），但用 `left + (right - left) / 2` 总是安全的习惯。

### 坑 2：死循环

```java
while (left < right) {
    int mid = left + (right - left) / 2;
    if (nums[mid] < target) {
        left = mid;           // 错！区间没有收缩，死循环
    } else {
        right = mid;
    }
}
```

`left = mid` 当 `right = left + 1` 时，`mid = left`，于是 `left` 不变，循环永远继续。**必须保证每次迭代区间严格缩小**。

### 坑 3：`right` 初始值写成 `nums.length - 1` 但循环用 `<`

```java
int right = nums.length - 1;
while (left < right) { ... }    // 漏掉了最后一个元素
```

这样最后一个元素永远不会被检查。要么 `right = nums.length`（左闭右开），要么循环用 `<=`。

### 坑 4：相等时直接返回

在「找下界/上界」的场景里，`if (nums[mid] == target) return mid;` 是错的——你要的是**第一个**等于 target 的位置，`mid` 可能只是中间某一个。只有「找任意一个」才能直接返回。

### 坑 5：二分「答案」而不是「下标」

很多题是「求最小的最大值」这类最优化问题，二分的对象是**答案值域**，不是数组下标：

```java
// 求把数组分成 k 段后，各段和的最大值最小是多少
int minimizeMaxSum(int[] nums, int k) {
    int lo = 0, hi = 0;
    for (int x : nums) { lo = Math.max(lo, x); hi += x; }
    while (lo < hi) {
        int mid = lo + (hi - lo) / 2;
        if (canSplit(nums, k, mid)) {
            hi = mid;                 // 可行，试着更小
        } else {
            lo = mid + 1;             // 不可行，必须更大
        }
    }
    return lo;
}
```

这里 `lo` 是「下界」（至少得能装下最大的单个元素），`hi` 是「上界」（全加起来一定可行）。模板和找下界完全一样，只是 `canSplit` 换成了自定义的判定函数。

## 二分查找的变体速查

| 需求 | 判断条件 | 返回值 |
|---|---|---|
| 找任意 target | `nums[mid] == target` 返回 | mid 或 -1 |
| 第一个 ≥ target | `nums[mid] < target` → left 右移 | left |
| 第一个 > target | `nums[mid] <= target` → left 右移 | left |
| 最后一个 ≤ target | 第一个 > target 的位置减 1 | left - 1 |
| 旋转数组找最小值 | 比较 `nums[mid]` 与 `nums[right]` | left |

## 用 Python 验证边界

手写容易错，可以用标准库对拍：

```python
import bisect

nums = [1, 2, 2, 2, 5]
target = 2
print(bisect.bisect_left(nums, target))    # 1，等价 lowerBound
print(bisect.bisect_right(nums, target))   # 4，等价 upperBound
print(bisect.bisect_right(nums, target) - bisect.bisect_left(nums, target))  # 3，出现次数
```

写题时先在纸上画一个小数组（3~5 个元素，含重复值）手跑一遍，比盯代码找 bug 快得多。**特别要测三种边界：target 比所有元素都小、比所有元素都大、数组只有一个元素。**

## 旋转数组：二分的典型变体

「在旋转过的有序数组里找目标值」是最能考察二分理解的一题。数组如 `[4,5,6,7,0,1,2]`，是 `[0,1,2,4,5,6,7]` 旋转后的结果。

关键观察：**取中点后，左右两半至少有一半是有序的**。判断依据是比较 `nums[mid]` 和 `nums[left]`：

```java
int searchRotated(int[] nums, int target) {
    int left = 0, right = nums.length - 1;
    while (left <= right) {
        int mid = left + (right - left) / 2;
        if (nums[mid] == target) return mid;
        if (nums[mid] >= nums[left]) {              // 左半有序
            if (target >= nums[left] && target < nums[mid]) {
                right = mid - 1;
            } else {
                left = mid + 1;
            }
        } else {                                    // 右半有序
            if (target > nums[mid] && target <= nums[right]) {
                left = mid + 1;
            } else {
                right = mid - 1;
            }
        }
    }
    return -1;
}
```

**注意 `nums[mid] >= nums[left]` 里的等号**。有重复元素时必须用 `>=`，否则 `nums[mid] == nums[left]` 时无法判断哪半有序。有重复元素且要精确判断时，退化成 O(n) 的写法（相等时 `left++`）是必要的。

另一个变体是「找最小值」：不需要判断 `target` 在哪，只要比较 `nums[mid]` 和 `nums[right]`，然后决定往哪边收缩。

```java
int findMin(int[] nums) {
    int left = 0, right = nums.length - 1;
    while (left < right) {
        int mid = left + (right - left) / 2;
        if (nums[mid] > nums[right]) {
            left = mid + 1;              // 最小值在右半
        } else {
            right = mid;                 // 最小值在左半（含 mid）
        }
    }
    return nums[left];
}
```

## 浮点数二分

数组下标二分是整数，但「求平方根」「求方程根」这类要二分**实数**。区别有两点：

1. **循环条件不是 `left < right`，而是精度判断**（`right - left > eps`）；
2. **边界更新不用 ±1**，因为实数没有「下一个」。

```java
double sqrt(double x) {
    if (x < 1) return x;
    double lo = 0, hi = x;
    for (int i = 0; i < 100; i++) {          // 迭代 100 次，精度足够
        double mid = (lo + hi) / 2;
        if (mid * mid > x) hi = mid;
        else lo = mid;
    }
    return lo;
}
```

**用固定迭代次数代替精度判断**是更稳的写法：100 次迭代能把区间缩到 `x / 2^100`，远超 double 的精度（53 位有效位）。用 `while (hi - lo > 1e-9)` 也没问题，但要注意浮点误差可能导致区间不再缩小，`for` 循环更安全。

## 边界检查清单

写完二分，按这个清单过一遍：

1. `left` 和 `right` 的初始值：`0` 和 `n-1`（闭区间）还是 `0` 和 `n`（左闭右开）？
2. 循环条件：和区间定义匹配吗？
3. `mid` 计算：用 `left + (right - left) / 2` 了吗？
4. 边界更新：`mid` 有可能被漏掉吗？有可能被重复包含导致死循环吗？
5. 返回值：是 `left`、`left - 1` 还是 `-1`？和题目要求的下标还是值对得上吗？
6. 边界用例：空数组、单元素、目标比全部小、目标比全部大、全是重复元素。

第 6 条最重要。**手跑一个 3 元素数组，比看十遍代码有用。**

## 参考资料

- 《编程珠玑》第 4 章 · 编写正确的程序
- Java 官方文档：`Arrays.binarySearch`（含 JDK 溢出 bug 修复记录）
- Python 官方文档：`bisect` 模块
- 《算法导论》第 2.3 节 · 分治法（归并排序中的二分思想）
