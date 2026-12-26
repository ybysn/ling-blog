---
title: 二叉树遍历：递归、迭代与 Morris
slug: binary-tree-traversal
date: 2026-11-22
description: 前中后序三种递归写法如何统一？迭代版为什么要用栈和标记，Morris 遍历怎样做到 O(1) 空间。
category: 数据结构与算法
tags: [二叉树, 算法, 遍历]
---

前序、中序、后序三份递归代码，差别只是那一行注释放在哪里，很多人是靠背下来的。把这「一行」讲清楚，迭代版为什么必须借助栈和标记、Morris 遍历怎样在不占额外空间的前提下走完一棵树，就都有了着落。这篇顺带讲了遍历的反向用法：由两种序列构造二叉树，以及序列化与反序列化。

## 三种遍历的本质区别

遍历的定义很简单：对每个节点，**「访问自己」这件事发生在什么位置**。

- 前序：访问自己 → 递归左 → 递归右
- 中序：递归左 → 访问自己 → 递归右
- 后序：递归左 → 递归右 → 访问自己

「前中后」说的是**根节点**在结果序列里的相对位置，不是别的。左子树的遍历永远在右子树之前，这一点三种都一样。

```java
void traverse(TreeNode root) {
    if (root == null) return;
    // 前序位置：在这里处理 root
    traverse(root.left);
    // 中序位置
    traverse(root.right);
    // 后序位置
}
```

## 递归写法的统一理解

递归最容易被忽略的是**三个位置都有用**，不只是「前序」。

- **前序位置**拿到的是「从父节点传下来的信息」，适合做自顶向下的传递（比如带层级的路径、累加和）；
- **后序位置**拿到的是「子树算完的结果」，适合做自底向上的汇总（比如求高度、求节点数、判断是否平衡）。

```java
// 后序位置最典型：算树高
int height(TreeNode root) {
    if (root == null) return 0;
    int l = height(root.left);      // 先知道左子树多高
    int r = height(root.right);     // 再知道右子树多高
    return Math.max(l, r) + 1;      // 后序位置：用子树结果算自己
}
```

把「求高度」和「判断平衡」放在一起就能看出后序的价值：判断平衡需要子树的高度，而高度只有后序遍历完才有。**前序遍历做不到「用子树结果决定自己」**，因为它还不知道子树长什么样。

## 迭代：用栈模拟递归

递归的系统栈本质是「保存返回地址」。手动实现时，用显式栈存节点。

### 前序

前序最简单：弹栈即访问，然后**先压右再压左**（因为栈是后进先出）。

```java
List<Integer> preorder(TreeNode root) {
    List<Integer> res = new ArrayList<>();
    Deque<TreeNode> stack = new ArrayDeque<>();
    if (root != null) stack.push(root);
    while (!stack.isEmpty()) {
        TreeNode cur = stack.pop();
        res.add(cur.val);
        if (cur.right != null) stack.push(cur.right);
        if (cur.left != null) stack.push(cur.left);
    }
    return res;
}
```

### 中序

中序不能「弹栈就访问」，得先一路向左走到头。

```java
List<Integer> inorder(TreeNode root) {
    List<Integer> res = new ArrayList<>();
    Deque<TreeNode> stack = new ArrayDeque<>();
    TreeNode cur = root;
    while (cur != null || !stack.isEmpty()) {
        while (cur != null) {           // 一路向左
            stack.push(cur);
            cur = cur.left;
        }
        cur = stack.pop();              // 左子树走完了，访问自己
        res.add(cur.val);
        cur = cur.right;                // 转向右子树
    }
    return res;
}
```

### 后序：反转法

后序是「左-右-根」。如果改成「根-右-左」再整体反转，就得到后序。而「根-右-左」和前序的「根-左-右」只差压栈顺序。

```java
List<Integer> postorder(TreeNode root) {
    LinkedList<Integer> res = new LinkedList<>();
    Deque<TreeNode> stack = new ArrayDeque<>();
    if (root != null) stack.push(root);
    while (!stack.isEmpty()) {
        TreeNode cur = stack.pop();
        res.addFirst(cur.val);          // 头插，等价于最后反转
        if (cur.left != null) stack.push(cur.left);
        if (cur.right != null) stack.push(cur.right);
    }
    return res;
}
```

这个写法很巧，但**面试时建议同时能写出「标记法」**，因为它更通用（也适用于 N 叉树）。

### 后序：标记法（通用）

用一个 `visited` 标记区分「第一次访问」和「子树已处理完」。

```java
List<Integer> postorderTag(TreeNode root) {
    List<Integer> res = new ArrayList<>();
    Deque<Object[]> stack = new ArrayDeque<>();
    if (root != null) stack.push(new Object[]{root, false});
    while (!stack.isEmpty()) {
        Object[] top = stack.pop();
        TreeNode node = (TreeNode) top[0];
        boolean visited = (Boolean) top[1];
        if (node == null) continue;
        if (visited) {
            res.add(node.val);          // 第二次出栈才输出
        } else {
            stack.push(new Object[]{node, true});     // 标记：下次出栈就输出
            stack.push(new Object[]{node.right, false});
            stack.push(new Object[]{node.left, false});
        }
    }
    return res;
}
```

## Morris 遍历：O(1) 空间

递归和栈都是 O(h) 空间（h 为树高，平衡树是 O(log n)，退化成链表是 O(n)）。**Morris 遍历用树的空闲指针（叶子节点的 null 指针）当作「返回线索」，做到 O(1) 空间。**

核心操作是找**前驱节点**：中序遍历时，当前节点 `cur` 的前驱是它左子树中的最右节点。

```
      4
     / \
    2   6
   / \
  1   3
```

对 `cur = 4`，左子树最右节点是 `3`。把 `3.right = 4`（原本是 null），就形成了一条「回到 4」的线索。

```java
List<Integer> morrisInorder(TreeNode root) {
    List<Integer> res = new ArrayList<>();
    TreeNode cur = root;
    while (cur != null) {
        if (cur.left == null) {
            res.add(cur.val);           // 没有左子树，直接访问
            cur = cur.right;
        } else {
            // 找左子树的最右节点（前驱）
            TreeNode pred = cur.left;
            while (pred.right != null && pred.right != cur) {
                pred = pred.right;
            }
            if (pred.right == null) {
                pred.right = cur;       // 建线索
                cur = cur.left;
            } else {
                pred.right = null;      // 断开线索，恢复树的原状
                res.add(cur.val);       // 左子树处理完，访问自己
                cur = cur.right;
            }
        }
    }
    return res;
}
```

**关键在 `pred.right != cur` 这个判断**：第一次到 `cur` 时 `pred.right` 是 null，于是建线索并往左走；第二次回来时 `pred.right` 已经指向 `cur`，于是知道「左子树走完了」，断线索、访问自己、转向右子树。

前序只需把 `res.add` 移到「建线索」的时候（第一次到达时访问），后序更复杂——需要把 `cur.left` 到 `pred` 这段路径**逆序输出**，通常用一个 `reverse` 辅助函数把链表的 right 指针反转。

| 遍历方式 | 时间 | 空间 | 代码复杂度 |
|---|---|---|---|
| 递归 | O(n) | O(h) | 最低 |
| 栈迭代 | O(n) | O(h) | 中 |
| Morris | O(n) | O(1) | 最高 |

## 层序遍历与变体

层序用**队列**，不是栈。它是 BFS，不是 DFS。

```java
List<List<Integer>> levelOrder(TreeNode root) {
    List<List<Integer>> res = new ArrayList<>();
    if (root == null) return res;
    Queue<TreeNode> q = new LinkedList<>();
    q.offer(root);
    while (!q.isEmpty()) {
        int size = q.size();            // 关键：先记录当前层节点数
        List<Integer> level = new ArrayList<>();
        for (int i = 0; i < size; i++) {
            TreeNode cur = q.poll();
            level.add(cur.val);
            if (cur.left != null) q.offer(cur.left);
            if (cur.right != null) q.offer(cur.right);
        }
        res.add(level);
    }
    return res;
}
```

**`int size = q.size()` 这一步是层序的核心**。不记录 size，就无法区分「这一层的结束」和「下一层的开始」。所有「按层处理」的需求——层最大值、右视图、每层平均值、之字形遍历——都依赖这个 size。

## 几个常见坑

**1. 空树判断。** 递归版本里 `if (root == null) return;` 是必须的，漏掉会 NPE。迭代版本里，如果根为空而直接 `stack.push(root)`，后面 `cur.val` 会 NPE。

**2. 后序不能用「前序反转」处理所有场景。** 「根-右-左 反转」得到的是「左-右-根」，对二叉树没问题；但 N 叉树的后序用标记法更清晰。

**3. 递归深度。** Java 默认栈约 512KB~1MB，深度几千的链状树就可能 `StackOverflowError`。生产代码里处理可能退化的树，用迭代更安全。

**4. Morris 会临时改树结构。** 遍历过程中 `pred.right` 被改写，如果中途抛异常，树就坏了。要么保证不抛异常，要么在 finally 里恢复。

## 构造二叉树：遍历的逆向应用

遍历的逆问题是「给定遍历序列，还原二叉树」。这是遍历顺序最直接的检验。

**结论先记住：中序 + 前序，或中序 + 后序，可以唯一确定一棵二叉树；前序 + 后序不行。**

为什么？因为中序的作用是「把左右子树切开」：

- 前序的第一个元素一定是根；
- 在中序里找到这个根，左边就是左子树的所有节点，右边就是右子树的所有节点；
- 于是子树大小确定，回到前序里按大小切出左右子树的区间，递归。

没有中序，前序和后序都只能告诉你「根在哪」，无法确定左右子树的分界。比如前序 `[1,2]`、后序 `[2,1]`，可能是「1 的左孩子是 2」，也可能是「1 的右孩子是 2」。

```java
TreeNode build(int[] preorder, int preStart, int preEnd,
               int[] inorder, int inStart, int inEnd) {
    if (preStart > preEnd) return null;
    int rootVal = preorder[preStart];
    int idx = indexOf(inorder, inStart, inEnd, rootVal);  // 中序里的位置
    int leftSize = idx - inStart;
    TreeNode root = new TreeNode(rootVal);
    root.left  = build(preorder, preStart + 1, preStart + leftSize,
                       inorder, inStart, idx - 1);
    root.right = build(preorder, preStart + leftSize + 1, preEnd,
                       inorder, idx + 1, inEnd);
    return root;
}
```

**`leftSize = idx - inStart` 是整段代码的核心**。它把「中序里的位置」换算成「子树节点个数」，才能在前序数组里正确切片。这个换算搞错，切出来的区间就是乱的。

`indexOf` 每次线性扫描会让复杂度退化成 O(n²)。用哈希表预处理「值 → 中序下标」的映射，整体就是 O(n)：

```java
Map<Integer, Integer> idxMap = new HashMap<>();
for (int i = 0; i < inorder.length; i++) idxMap.put(inorder[i], i);
```

## 序列化：遍历的应用

「把二叉树存成字符串，再还原回来」是遍历的另一个典型应用。用前序遍历最简单，但要**标记空节点**，否则无法区分「左孩子为空」和「没有左子树」：

```java
// 前序序列化，用 "#" 表示 null
void serialize(TreeNode root, StringBuilder sb) {
    if (root == null) { sb.append("#,"); return; }
    sb.append(root.val).append(",");
    serialize(root.left, sb);
    serialize(root.right, sb);
}
```

`[1,2,#,#,3,4,#,#,#]` 能唯一还原。只用中序或只用后序也能做，但前序最直观（根在最前，递归顺序和序列顺序一致）。

**不要用「按层遍历 + 省略 null」的写法**，那样序列不唯一：`[1,2]` 可能是「1 的左孩子是 2」也可能是「1 的右孩子是 2」。

## 一个对照表

| 需求 | 用的遍历 | 备注 |
|---|---|---|
| 求树高 / 节点数 / 直径 | 后序 | 需要子树结果 |
| 判断是否平衡 / 对称 | 后序 | 需要两边对比 |
| 求根到叶的路径和 | 前序 | 需要从上往下传递 |
| 二叉搜索树找第 k 小 | 中序 | 中序即有序序列 |
| 序列化 / 反序列化 | 前序（带 null 标记） | 也可用后序 |
| 层最大值 / 右视图 | 层序 | 需要记录每层 size |
| 求 LCA（最近公共祖先） | 后序 | 自底向上找 |

这张表可以反过来用：**先想清楚「我需要子树的结果还是父节点的信息」，就能定下用哪种遍历。** 需要「用子树结果算自己」的，一律后序；需要「把父节点信息传给子节点」的，一律前序。

## 参考资料

- LeetCode：94. 二叉树的中序遍历（含 Morris 解法）
- 《算法导论》第 12 章 · 二叉搜索树
- Morris, Joseph M. "Traversing binary trees simply and cheaply." (1979)
