---
title: LRU 与 LFU 缓存淘汰算法实现
slug: lru-and-lfu
date: 2026-09-30
description: LRU 为什么用哈希表加双向链表就能做到 O(1)，LFU 又如何用频次桶实现，以及两者各自的失效场景和实现细节。
category: 数据结构与算法
tags: [缓存, 算法, 数据结构]
---

缓存装不下时总得选择丢掉哪些 key，扔错了就会把真正热的那批清掉。LRU 靠时间局部性，用一张哈希表加一条双向链表把查找与移动都做到 O(1)；LFU 换用访问频次，却在老热点与新热点之间两头为难。两者的 O(1) 实现、各自怎么失效、并发下要补什么，是下面要逐一交代的。

## 为什么需要淘汰

缓存容量有限，满了必须扔点什么。扔谁，就是淘汰策略要回答的问题。

| 策略 | 依据 | 优点 | 缺点 |
|---|---|---|---|
| FIFO | 进入顺序 | 实现最简单 | 最早进来的可能是最热的 |
| LRU | 最近一次访问时间 | 符合时间局部性 | 偶发的批量扫描会污染缓存 |
| LFU | 历史访问频次 | 抗扫描 | 老热点难以淘汰，新热点上不来 |
| ARC / W-TinyLFU | LRU + LFU 自适应 | 综合表现最好 | 实现复杂 |

LRU（Least Recently Used）和 LFU（Least Frequently Used）是最常被问的两个，本文给出它们的 O(1) 实现。

## LRU：哈希表 + 双向链表

### 核心思路

**访问时间有先后顺序**，用链表维护这个顺序：

- 链表头部放「最近访问」的；
- 链表尾部放「最久未访问」的；
- 访问一个节点，把它**移到头部**；
- 容量满了，**删掉尾部**节点。

但链表查找是 O(n)。所以再配一个 **哈希表**存 `key → 节点引用`，做到 O(1) 定位。

为什么用**双向**链表而不是单链表？因为要 O(1) 删除中间节点，删除必须知道前驱；单链表只能从头遍历找前驱，退化成 O(n)。双向链表每个节点多存一个 `prev` 指针，换来了 O(1) 删除。

### Java 实现

```java
class LRUCache {
    private class Node {
        int key, value;
        Node prev, next;
        Node(int k, int v) { key = k; value = v; }
    }

    private final int capacity;
    private final Map<Integer, Node> map = new HashMap<>();
    private final Node head = new Node(0, 0);   // 哨兵：头
    private final Node tail = new Node(0, 0);   // 哨兵：尾

    public LRUCache(int capacity) {
        this.capacity = capacity;
        head.next = tail;
        tail.prev = head;
    }

    public int get(int key) {
        Node node = map.get(key);
        if (node == null) return -1;
        moveToHead(node);
        return node.value;
    }

    public void put(int key, int value) {
        Node node = map.get(key);
        if (node != null) {
            node.value = value;
            moveToHead(node);
            return;
        }
        if (map.size() == capacity) {
            Node lru = tail.prev;               // 尾部前一个就是最久未用的
            remove(lru);
            map.remove(lru.key);
        }
        Node newNode = new Node(key, value);
        map.put(key, newNode);
        addToHead(newNode);
    }

    private void remove(Node node) {
        node.prev.next = node.next;
        node.next.prev = node.prev;
    }

    private void addToHead(Node node) {
        node.next = head.next;
        node.prev = head;
        head.next.prev = node;
        head.next = node;
    }

    private void moveToHead(Node node) {
        remove(node);
        addToHead(node);
    }
}
```

**两个哨兵节点是简化代码的关键**。没有哨兵，`remove` 和 `addToHead` 里要判空（头节点没有前驱、尾节点没有后继），代码会多出一堆 `if`。加了哨兵，所有节点都有前驱和后继，边界情况消失。

### 用 LinkedHashMap 偷懒

Java 的 `LinkedHashMap` 本身就维护了一个双向链表，构造时传 `accessOrder = true` 就能按访问顺序排列：

```java
class LRUCacheSimple extends LinkedHashMap<Integer, Integer> {
    private final int capacity;

    public LRUCacheSimple(int capacity) {
        super(capacity, 0.75f, true);   // true = accessOrder，按访问顺序
        this.capacity = capacity;
    }

    @Override
    protected boolean removeEldestEntry(Map.Entry<Integer, Integer> eldest) {
        return size() > capacity;       // 超容量时删掉最老的
    }

    public int get(int key) { return getOrDefault(key, -1); }
    public void put(int key, int value) { super.put(key, value); }
}
```

`removeEldestEntry` 是模板方法，`put` 之后自动回调。生产代码里用这个就够了，但**面试要能手写**——考的就是你能不能想到「哈希表 + 双向链表」。

### Python 实现（OrderedDict）

```python
from collections import OrderedDict

class LRUCache:
    def __init__(self, capacity: int):
        self.capacity = capacity
        self.data = OrderedDict()

    def get(self, key: int) -> int:
        if key not in self.data:
            return -1
        self.data.move_to_end(key)      # 移到末尾表示最近使用
        return self.data[key]

    def put(self, key: int, value: int) -> None:
        if key in self.data:
            self.data.move_to_end(key)
        self.data[key] = value
        if len(self.data) > self.capacity:
            self.data.popitem(last=False)   # 弹出最老的（开头）
```

Python 3.7+ 的普通 `dict` 也保序，但缺少 `move_to_end` 和 `popitem(last=False)` 这两个 O(1) 操作，直接用 `del` 再插入也能实现，只是代码不如 `OrderedDict` 直白。

## LFU：频次桶

### 核心思路

LRU 只看「最近」，LFU 看「最频繁」。LFU 要解决两个问题：

1. 快速找到**频次最小**的那批 key；
2. 频次相同时，淘汰**最久没用**的那个（LRU 作为 tie-breaker）。

经典实现是**两层结构**：

- `freqMap`：`频次 → 该频次下所有 key 的双向链表`（链表内按 LRU 排序）；
- `keyMap`：`key → 节点`，节点里记着 `freq` 和所在链表；
- `minFreq`：当前最小频次，删除时直接从 `freqMap.get(minFreq)` 取链表尾部。

```
freqMap:
  1 → [C] → [B]        （B 最近用，C 最久没用）
  2 → [A]
  3 → [D]
minFreq = 1
```

每次访问 key：
- 从 `freq = f` 的链表里摘下来；
- 插到 `freq = f+1` 的链表头部；
- 如果 `f == minFreq` 且原链表空了，`minFreq++`。

删除时：
- 取 `freqMap.get(minFreq)` 的**尾部**节点；
- 从链表中移除，从 `keyMap` 移除；
- 如果该链表空了，`minFreq++`。

```java
class LFUCache {
    private class Node {
        int key, value, freq = 1;
        Node prev, next;
        Node(int k, int v) { key = k; value = v; }
    }

    private final int capacity;
    private final Map<Integer, Node> keyMap = new HashMap<>();
    private final Map<Integer, Deque<Node>> freqMap = new HashMap<>();
    private int minFreq = 0;

    public LFUCache(int capacity) { this.capacity = capacity; }

    public int get(int key) {
        Node node = keyMap.get(key);
        if (node == null) return -1;
        increaseFreq(node);
        return node.value;
    }

    public void put(int key, int value) {
        if (capacity == 0) return;
        Node node = keyMap.get(key);
        if (node != null) {
            node.value = value;
            increaseFreq(node);
            return;
        }
        if (keyMap.size() == capacity) {
            // 淘汰频次最小那一组里最久没用的（队尾）
            Deque<Node> minList = freqMap.get(minFreq);
            Node victim = minList.pollLast();
            keyMap.remove(victim.key);
            if (minList.isEmpty()) freqMap.remove(minFreq);
        }
        Node newNode = new Node(key, value);
        keyMap.put(key, newNode);
        freqMap.computeIfAbsent(1, k -> new ArrayDeque<>()).offerFirst(newNode);
        minFreq = 1;                       // 新节点频次为 1，最小频次必为 1
    }

    private void increaseFreq(Node node) {
        int f = node.freq;
        Deque<Node> oldList = freqMap.get(f);
        oldList.remove(node);              // Deque.remove(Object) 是 O(n)，见下方说明
        if (oldList.isEmpty()) {
            freqMap.remove(f);
            if (minFreq == f) minFreq = f + 1;
        }
        node.freq = f + 1;
        freqMap.computeIfAbsent(f + 1, k -> new ArrayDeque<>()).offerFirst(node);
    }
}
```

**注意上面代码里的注释**：`ArrayDeque.remove(Object)` 是 O(n) 的，严格来说这个实现不是 O(1)。要做到真正的 O(1)，得给每个频次桶维护一条双向链表（节点自带 `prev/next`），摘除时用指针操作而不是 `remove(Object)`。LeetCode 460 的标准解法就是这么做的。这里为了代码可读性用了 `Deque`，**面试时要主动说明这个差异**。

### 一个必须记住的细节

`minFreq` 的更新只在两处：

- **插入新节点**时，`minFreq = 1`（因为新节点频次是 1，一定是最小的）；
- **淘汰节点后**，如果该桶空了，`minFreq++`。

不要试图「每次操作都重新扫描 `freqMap` 找最小值」——那就 O(n) 了。`minFreq` 单调递增、只在特定时机 +1，是这个算法 O(1) 的关键。

## LRU 的致命问题：缓存污染

一次全表扫描（比如导出报表）会把大量「只用一次」的数据塞进 LRU 头部，把真正的热点挤到尾部淘汰掉。结果缓存命中率断崖式下降。

缓解方式：

- **把一次性扫描的数据标记为不缓存**（业务层判断）；
- **用 LFU**：只访问一次的 key 频次为 1，很快被淘汰；
- **用 W-TinyLFU**：Caffeine 缓存库的默认策略，用 Count-Min Sketch 统计频次、用窗口 LRU 处理突发流量，综合效果最好。

LFU 也有自己的问题：**老热点难以淘汰**。一个十年前很热、现在没人访问的 key，频次可能还是最高的。常见修正是「**频次衰减**」——定期把所有 key 的频次减半，或者按时间窗口统计频次。

## 复杂度对比

| 算法 | get | put | 空间 |
|---|---|---|---|
| LRU | O(1) | O(1) | O(capacity) |
| LFU（标准） | O(1) | O(1) | O(capacity) |
| LFU（用 Deque.remove） | O(n) | O(n) | O(capacity) |

## 并发场景下的实现

单线程的 LRU 好写，多线程就不一样了。至少要处理三个问题：

**1. 读写互斥。** `get` 会修改链表顺序，所以不是纯读操作，必须加写锁。用 `ReentrantReadWriteLock` 的读锁反而会出错——多个线程同时 `moveToHead` 会把链表改乱。**所以 LRU 的 `get` 要用排他锁**，这也是 LRU 并发性能差的原因。

**2. 分段锁。** 一个改进是把缓存分成多个段（segment），每段一个独立锁。代价是「全局 LRU」变成「段内 LRU」，淘汰不再严格全局最久未用，但并发度提升 N 倍。Java 早期的 `ConcurrentHashMap` 就是分段锁思路。

**3. 近似 LRU。** Redis 的做法值得借鉴：**不维护链表，只在对象里存一个 `lru` 时钟戳**（24 位，秒级精度），淘汰时**随机采样 N 个 key，淘汰其中 `lru` 最小的**。

```bash
redis-cli CONFIG GET maxmemory-policy
# noeviction / allkeys-lru / volatile-lru / allkeys-lfu / volatile-lfu
# volatile-ttl / allkeys-random / volatile-random

redis-cli CONFIG GET maxmemory-samples
# 默认 5，采样的 key 数量
```

采样 5 个 key 的近似 LRU，在实测中命中率和严格 LRU 相差很小（Redis 作者做过对比测试），但省掉了维护链表的全部开销和锁竞争。**这是一个典型的「用一点点准确度换大量性能」的工程取舍**，值得记住。

Redis 7.0 之后还有 `lru` 时钟的精度问题和 `idle` 计算方式（`OBJECT IDLETIME` 读的就是 `lru` 字段），但整体思路没变。

## 从 LRU 到 W-TinyLFU

Caffeine（Java 缓存库）用的是 **W-TinyLFU**，可以看作 LRU 和 LFU 的融合，结构分三层：

1. **Window Cache**：一个小的 LRU 窗口（约占 1% 容量），新数据先进这里。作用是应对突发流量，让「突然变热」的数据有机会留下。
2. **Main Cache**：主体是 SLRU（Segmented LRU，分成 probation 和 protected 两段），把「访问两次以上」的数据从 probation 提升到 protected。
3. **TinyLFU 频率过滤器**：用 **Count-Min Sketch**（一种概率计数结构）记录访问频次。当 Window 要淘汰数据、Main 要淘汰数据时，比较两者的频次，**留下频次高的**。

Count-Min Sketch 的妙处是：**用固定的几 KB 内存就能统计百万级 key 的频次**，代价是「频次可能被高估」（多个 key 哈希冲突），但对「谁更热」的相对判断足够用。加上「定期把计数减半」的衰减机制，解决 LFU「老热点不淘汰」的问题。

```java
// Caffeine 用法，生产首选
Cache<String, String> cache = Caffeine.newBuilder()
    .maximumSize(10_000)
    .expireAfterWrite(10, TimeUnit.MINUTES)
    .recordStats()
    .build();
```

## 一个常被问的问题：为什么不用 LRU 存 Redis 的 key

Redis 自己也用了近似 LRU，原因和上面一样：**严格 LRU 需要一条全局双向链表，每个 key 都要维护指针，内存开销大（两个指针 = 16 字节，1000 万个 key 就是 160MB），而且每次访问都要改链表、并发要加锁**。在 Redis 这种「内存紧张 + 单线程」的环境里，这个代价不划算。

反过来说，**如果你的缓存规模小、要求精确淘汰，用严格 LRU 没问题**；规模大了，就该考虑采样或者 W-TinyLFU。

## 参考资料

- LeetCode：146. LRU 缓存、460. LFU 缓存
- Java 官方文档：LinkedHashMap（`removeEldestEntry`、`accessOrder`）
- Python 官方文档：collections.OrderedDict
- Caffeine 官方文档：W-TinyLFU 设计说明
