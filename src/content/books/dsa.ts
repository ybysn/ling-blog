import type { Book } from '@/lib/books';

/**
 * 《数据结构与算法》
 * 骨架参照：Cormen et al.《算法导论》(CLRS) 第 4 版；
 *          Sedgewick & Wayne《算法》第 4 版（官方免费）。
 * 内容为本馆原创条目，非原书搬运。
 */
export const dsaBook: Book = {
  slug: 'dsa',
  title: '数据结构与算法',
  subtitle: '从循环不变式到 NP 完全：以经典教材为骨架的完整路径',
  category: '数据结构与算法',
  audience:
    '具备一门编程语言的基础即可开始。前四部分自成体系，可按顺序读；第五、六部分依赖图论基础，建议读完第四部分再进入。',
  preface: [
    '这本书回答两个问题：给定一个问题，用什么结构存它；给定一种结构，在它之上的操作要付出多大代价。前者是数据结构，后者是算法分析，两者分不开——哈希表的 O(1) 不是承诺而是期望，快排的 O(n log n) 不是最坏而是平均，本书始终把结论成立的条件讲在结论之前。',
    '骨架参照 Cormen 等《算法导论》第四版与 Sedgewick、Wayne《算法》第四版的部章安排：先建立复杂度分析与证明的工具，再进入基本结构与排序，然后是高级结构、图算法，最后落在动态规划、贪心与计算复杂性的边界。每章可以独立阅读，但跨章的依赖在文中以参见标出。',
    '所有条目为本馆原创，不搬运原书文字；引用的定义、定理与复杂度结论均可在章末参考文献中核对。代码以类伪代码或具体语言给出，重在不变量与边界，而非可直接运行的工程实现。',
  ],
  references: [
    { title: '算法导论（Introduction to Algorithms, 4th ed.）', author: 'T. H. Cormen, C. E. Leiserson, R. L. Rivest, C. Stein', note: '部章骨架的主要来源；定理表述与证明思路参照' },
    { title: '算法（Algorithms, 4th ed.）', author: 'R. Sedgewick, K. Wayne', note: '官方免费开放 algs4.cs.princeton.edu；图算法与字符串部分的编排参照' },
    { title: 'Introduction to Algorithms (6.006), MIT OpenCourseWare', author: 'MIT', note: '配套公开课讲义与习题' },
    { title: 'The Art of Computer Programming, Vol. 1–4', author: 'D. E. Knuth', note: '经典参考；具体分析技术的进一步阅读' },
  ],
  parts: [
    {
      title: '第一部分 基础知识',
      subtitle: '复杂度、递归式与证明工具',
      chapters: [
        { slug: 'asymptotic-notation', title: '渐进记号与复杂度分析' },
        { slug: 'recurrence-solving', title: '递归式求解：代入法、递归树与主定理' },
        { slug: 'divide-and-conquer-master-theorem', title: '分治策略与主定理' },
        { slug: 'amortized-analysis', title: '摊还分析：聚合、记账与势能法' },
        { slug: 'randomized-algorithms', title: '随机化算法：期望与最坏输入的消失' },
      ],
    },
    {
      title: '第二部分 排序与顺序统计',
      subtitle: '比较排序的界与线性时间的突破',
      chapters: [
        { slug: 'insertion-sort-and-loop-invariant', title: '插入排序与循环不变式' },
        { slug: 'merge-sort-analysis', title: '归并排序与分治合并' },
        { slug: 'heap-and-heap-sort', title: '堆与堆排序' },
        { slug: 'quicksort-analysis', title: '快速排序的分析与优化' },
        { slug: 'counting-radix-bucket-sort', title: '线性时间排序：计数、基数与桶排序' },
        { slug: 'sorting-complexity', title: '排序算法总览：稳定性、最坏情况与工程选择' },
        { slug: 'order-statistics-selection', title: '顺序统计量与线性时间选择' },
        { slug: 'binary-search-boundaries', title: '二分查找的边界：四种写法与循环不变量' },
      ],
    },
    {
      title: '第三部分 基本数据结构',
      subtitle: '从线性结构到哈希与不相交集合',
      chapters: [
        { slug: 'stack-queue-monotonic', title: '栈、队列与单调结构' },
        { slug: 'linked-list-patterns', title: '链表：指针操作与常见题型' },
        { slug: 'hash-table-collisions', title: '哈希表：冲突解决与装载因子' },
        { slug: 'binary-tree-traversal', title: '二叉树遍历：递归、迭代与 Morris' },
        { slug: 'union-find', title: '并查集：路径压缩与按秩合并' },
        { slug: 'bit-manipulation', title: '位运算：状态压缩与常用技巧' },
        { slug: 'sliding-window', title: '滑动窗口与双指针' },
        { slug: 'lru-and-lfu', title: 'LRU 与 LFU：缓存淘汰的结构组合' },
      ],
    },
    {
      title: '第四部分 高级数据结构',
      subtitle: '平衡树、堆的变体与区间结构',
      chapters: [
        { slug: 'avl-and-balanced-bst', title: 'AVL 树与平衡二叉搜索树' },
        { slug: 'red-black-tree', title: '红黑树：五条性质与旋转' },
        { slug: 'b-tree-and-b-plus-tree', title: 'B 树与 B+ 树：面向外存的索引结构' },
        { slug: 'skip-list', title: '跳表：随机化平衡与实现' },
        { slug: 'segment-tree-fenwick', title: '线段树与树状数组' },
        { slug: 'trie-and-kmp', title: 'Trie 与 KMP：前缀结构与字符串匹配' },
      ],
    },
    {
      title: '第五部分 图算法',
      subtitle: '遍历、最短路、生成树与网络流',
      chapters: [
        { slug: 'graph-representation-bfs-dfs', title: '图的表示与 BFS/DFS' },
        { slug: 'topological-sort-dag', title: '拓扑排序与 DAG 上的动态规划' },
        { slug: 'strongly-connected-components', title: '强连通分量：Kosaraju 与 Tarjan' },
        { slug: 'minimum-spanning-tree', title: '最小生成树：Prim 与 Kruskal' },
        { slug: 'shortest-path-dijkstra', title: '单源最短路径：Dijkstra 与优先队列' },
        { slug: 'bellman-ford-spfa', title: 'Bellman-Ford、SPFA 与负权环' },
        { slug: 'floyd-warshall', title: 'Floyd-Warshall 与多源最短路径' },
        { slug: 'max-flow-min-cut', title: '最大流最小割：Ford-Fulkerson 与 Dinic' },
        { slug: 'bipartite-matching', title: '二分图匹配：匈牙利算法与最大流建模' },
      ],
    },
    {
      title: '第六部分 算法设计与计算复杂性',
      subtitle: '动态规划、贪心与难解问题',
      chapters: [
        { slug: 'dynamic-programming', title: '动态规划：状态定义、转移与空间优化' },
        { slug: 'dp-knapsack-lcs-matrix-chain', title: '动态规划经典模型：背包、LCS 与矩阵链' },
        { slug: 'greedy-algorithms', title: '贪心算法：活动选择与拟阵视角' },
        { slug: 'huffman-coding', title: '哈夫曼编码：贪心正确性的完整证明' },
        { slug: 'backtracking', title: '回溯：全排列、子集与剪枝' },
        { slug: 'np-complete-and-reduction', title: 'NP 完全性与多项式归约' },
      ],
    },
  ],
};

export const allBooks: Book[] = [dsaBook];
