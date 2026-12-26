---
title: Java 集合框架与 Stream：从数据结构到惰性管道
slug: java-collections-stream
date: 2026-10-24
description: 梳理 List、Set、Map 的底层实现与复杂度取舍，讲清 Stream 的惰性求值、短路与并行流的适用边界，以及常见性能陷阱。
category: 编程语言
tags: [Java, 集合, Stream]
---

同样是存一批元素，选 ArrayList 还是 LinkedList，代价可能差出一个数量级；同样是一段遍历逻辑，写成 for 循环还是 Stream，行为也可能完全不同。集合框架的三层结构决定了每种实现的复杂度账本，而 Stream 的惰性求值、短路与并行切分又给这份账本添了新的变量。把哈希扰动、扩容代价、迭代器的失效检测、并行流的开销这些点连起来看，性能问题往往在选类型的那一刻就埋下了。

## 框架的三层结构

Java 集合框架的设计是「接口 - 抽象类 - 具体实现」三层：`Collection` 与 `Map` 是两条并行的根接口（`Map` 不属于 `Collection`），`AbstractList`、`AbstractMap` 这类骨架类提供默认实现，具体类决定数据结构。

把常用实现的底层结构记清楚，绝大多数性能问题就能直接定位：

| 实现 | 底层结构 | `get` | `add` | `contains` | 有序性 |
|---|---|---|---|---|---|
| `ArrayList` | 可扩容数组 | O(1) | 尾部均摊 O(1)，中间 O(n) | O(n) | 插入顺序 |
| `LinkedList` | 双向链表 | O(n) | 头尾 O(1) | O(n) | 插入顺序 |
| `HashMap` | 数组 + 链表 / 红黑树 | 平均 O(1) | 平均 O(1) | 平均 O(1) | 无序 |
| `TreeMap` | 红黑树 | O(log n) | O(log n) | O(log n) | 按 key 排序 |
| `LinkedHashMap` | HashMap + 双向链表 | 平均 O(1) | 平均 O(1) | 平均 O(1) | 插入或访问顺序 |
| `ArrayDeque` | 循环数组 | 头尾 O(1) | 头尾均摊 O(1) | O(n) | 双端队列 |

> `LinkedList` 是最容易被误用的类。它只在「频繁在已知节点处插入删除」时有优势，而 Java 的 `LinkedList` 并不暴露节点，`get(i)` 还要 O(n) 遍历，实践中几乎总被 `ArrayList` 或 `ArrayDeque` 替代。

## HashMap 的扩容与哈希扰动

`HashMap` 的 `put` 流程值得记住，因为它解释了两个高频问题：

1. 计算 `hash(key)` 时做扰动：`h ^ (h >>> 16)`，把高位信息混入低位，避免只用低位导致碰撞集中；
2. 定位桶用 `(n - 1) & hash`，要求容量是 2 的幂，所以默认容量 16、扩容翻倍；
3. 碰撞后先挂链表（JDK 8 起），当单桶链表长度达到 8 且总容量 ≥ 64 时转红黑树，查询从 O(n) 降到 O(log n)；
4. 元素个数超过 `capacity * loadFactor`（默认 0.75）时扩容到两倍，并重新分配所有元素。

扩容是 `HashMap` 最贵的操作。已知数据量时用 `new HashMap<>(expectedSize * 4 / 3 + 1)` 或 `HashMap.newHashMap(expectedSize)`（JDK 19+）能避免多次 rehash。

```java
import java.util.*;

public class MapDemo {
    public static void main(String[] args) {
        // 预分配容量，避免扩容
        Map<String, Integer> m = new HashMap<>(16);

        // computeIfAbsent：只在缺失时计算并放入，避免 get + put 两次查找
        m.computeIfAbsent("apple", k -> 0);
        m.merge("apple", 1, Integer::sum);        // 计数惯用法
        m.computeIfPresent("apple", (k, v) -> v + 1);

        // key 必须正确实现 equals 与 hashCode，否则 get 永远拿不到
        System.out.println(m);                    // {apple=2}

        // 遍历时删除只能用 Iterator 或 removeIf，否则抛 ConcurrentModificationException
        List<Integer> list = new ArrayList<>(List.of(1, 2, 3, 4));
        list.removeIf(x -> x % 2 == 0);
        System.out.println(list);                 // [1, 3]

        // 不可变集合：JDK 9+，写入直接抛 UnsupportedOperationException
        List<String> frozen = List.of("a", "b");
        Set<String> set = Set.of("a", "b");       // 元素重复会在创建时抛 IllegalArgumentException
    }
}
```

注意 `List.of` 与 `Arrays.asList` 的差别：前者完全不可变、不允许 `null` 元素；后者长度固定但元素可改（`set` 可以，`add` 不行），且允许 `null`。JDK 8 时代大量代码用 `Arrays.asList`，升级后混用容易踩坑。

## Stream 的惰性管道

Stream 不是数据结构，是一条「源 - 中间操作 - 终止操作」的管道。关键性质是**中间操作惰性**：`filter`、`map` 只是往管道上挂一个阶段，什么都不执行，直到终止操作被调用。

```java
import java.util.*;
import java.util.stream.*;

public class StreamDemo {
    public static void main(String[] args) {
        List<String> words = List.of("delta", "alpha", "charlie", "bravo", "echo");

        // 惰性验证：这里没有任何输出
        Stream<String> pipeline = words.stream()
            .filter(w -> { System.out.println("filter " + w); return w.length() > 4; })
            .map(String::toUpperCase);

        // 终止操作才真正执行；limit(2) 是短路操作，filter 只会被调用两次
        List<String> result = pipeline.limit(2).collect(Collectors.toList());
        System.out.println(result);   // [DELTA, CHARLIE]

        // 分组：按长度分桶
        Map<Integer, List<String>> byLen = words.stream()
            .collect(Collectors.groupingBy(String::length));
        System.out.println(byLen);

        // 统计：一次遍历得到计数、求和、平均
        IntSummaryStatistics stat = words.stream()
            .collect(Collectors.summarizingInt(String::length));
        System.out.println(stat.getAverage() + " " + stat.getMax());

        // 并行流：数据量大且每个元素计算重时才划算
        long count = words.parallelStream().filter(w -> w.length() > 4).count();
        System.out.println(count);
    }
}
```

短路（`limit`、`findFirst`、`anyMatch`）与惰性的组合，让 Stream 可以处理无限流：

```java
Stream.iterate(1, n -> n * 2).limit(10).forEach(System.out::println);
```

## 并行流的代价

`parallelStream()` 默认用公共的 `ForkJoinPool.commonPool()`，线程数等于 CPU 核数减一。它的适用范围比很多人以为的窄：

| 条件 | 是否适合并行流 |
|---|---|
| 数据量大（万级以上）且计算密集 | 适合 |
| 数据量小、元素处理很快 | 不适合，拆分与合并开销大于收益 |
| 源是 `LinkedList`、`Iterator` | 不适合，难以均匀拆分 |
| 阶段里有 `sorted`、`distinct`、`limit` | 谨慎，串行化或状态维护开销大 |
| 有阻塞 I/O | 绝对不适合，会卡死公共池 |
| 阶段里修改共享可变状态 | 不能并行，结果不确定 |

> 公共池是全局共享资源，一个慢任务就能拖累整个应用里所有用并行流的代码。I/O 密集场景应该自己建 `ForkJoinPool` 并显式提交。

## 常见坑

**`Collectors.toMap` 遇到重复 key 直接抛异常。** 默认实现是 `HashMap::put`，键冲突时抛 `IllegalStateException: Duplicate key`。必须传第三个参数：`Collectors.toMap(k, v, (a, b) -> a)`。

**Stream 只能消费一次。** 复用同一个 Stream 对象会抛 `IllegalStateException: stream has already been operated upon or closed`。需要多次使用就从集合重新 `stream()`。

**在 `forEach` 里做有副作用的修改。** 对 `ArrayList` 的 `stream().forEach(...)` 里 `add`，同样会触发 `ConcurrentModificationException` 或结果错乱。收集到新集合并替换引用才是干净写法。

**`Collectors.toList()` 返回可变列表但未指定实现。** JDK 10 起可以用 `toUnmodifiableList()` 明确要不可变；JDK 16 的 `Stream.toList()` 直接返回不可变列表。依赖可修改性时不要用 `Stream.toList()`。

**`Optional` 当字段或参数。** `Optional` 是为返回值设计的，把它放进字段会增加一层包装、影响序列化；字段用 `null` 加文档约定更常见。

**用 `subList` 后修改原列表。** `subList` 返回的是视图，原列表结构变化后视图操作会抛 `ConcurrentModificationException`。需要独立副本就 `new ArrayList<>(list.subList(a, b))`。

**`HashMap` 的 key 用可变对象。** 如果 `hashCode` 依赖的字段被修改，元素就永远找不到了。key 应使用不可变对象（`String`、`Integer`、`record`）。

## 为什么 Stream 没有索引

`Stream` 接口里没有 `get(i)`，也没有 `size()`。这不是设计遗漏，而是刻意为之：流可能来自无限序列、来自网络、来自 `Files.lines`，长度未知；而且一旦允许随机访问，并行拆分的均匀性就无法保证。

代价是写代码时要换一种思路。取第 n 个元素用 `skip(n).findFirst()`，取前 n 个用 `limit(n)`，需要下标又要用到下标值就考虑 `IntStream.range(0, list.size())`。如果逻辑里频繁出现「需要知道这是第几个元素」，那往往是该用 `for` 循环的信号，而不是硬套 Stream。

同样值得注意的是：`forEach` 不保证顺序，在并行流里顺序更不可依赖；需要顺序时用 `forEachOrdered`，但它会强制串行合并，抵消并行的收益。

## 迭代器的失效检测

`ArrayList` 内部有一个 `modCount` 字段，每次结构性修改（`add`、`remove`、`clear`）都会自增。`Iterator` 创建时把当时的 `modCount` 记在 `expectedModCount` 里，每次 `next()` 都做一次比对，不一致就抛 `ConcurrentModificationException`。

这个机制叫 **fail-fast**，它是「尽力检测」而不是并发安全保证：它只能发现结构性修改，发现不了元素值被改；它也不是原子的，多线程下可能漏检。真正的并发容器（`CopyOnWriteArrayList`、`ConcurrentHashMap`）用的是弱一致迭代器——遍历期间允许看到部分更新，但不会抛异常。

`fail-fast` 的替代方案是 `Iterator.remove()` 或 `removeIf`，因为只有迭代器自己能同步更新 `expectedModCount`。理解这一点之后，`for (X x : list) { list.remove(x); }` 为什么必炸就有了明确原因，而不是一条需要背下来的规则。

## 工程上的选择建议

| 需求 | 推荐 |
|---|---|
| 普通有序列表 | `ArrayList` |
| 队列 / 栈 / 双端操作 | `ArrayDeque`（比 `LinkedList` 快） |
| 快速查找、无顺序要求 | `HashMap` |
| 需要排序或范围查询 | `TreeMap` |
| 需要保留插入顺序或做 LRU | `LinkedHashMap`（`removeEldestEntry`） |
| 并发读多写少 | `ConcurrentHashMap` |
| 只读常量集合 | `List.of` / `Map.of` |

Stream 适合「对集合做一次性的声明式转换」，但它不是万能替代循环：需要索引、需要提前退出、需要操作多个集合、或者逻辑里有复杂控制流时，普通 `for` 循环更清晰也更快。集合的选择则先问「需要什么顺序保证」和「访问模式是随机还是顺序」，答案基本就定了。

## 参考资料

- Java SE 官方 API 文档：`java.util`、`java.util.stream`、`java.util.HashMap`
- 《Effective Java》（第 3 版）：Item 11、Item 42-48（Lambda 与 Stream）
- JDK 官方文档：HashMap 实现说明、Stream 的 `java.util.stream` 包描述（惰性、短路、并行性）
- JEP 269（Collection Factory Methods）、JEP 232（Stream API）
