---
title: JVM 内存结构与垃圾回收器
slug: jvm-memory-and-gc
date: 2026-11-18
description: 堆、栈、方法区各存什么，对象怎么分配和晋升，G1 与 ZGC 的分代与并发思路，以及常用启动参数和 GC 日志的读法。
category: 编程语言
tags: [Java, JVM, 垃圾回收]
---

同一条内存溢出报错，可能指向堆、元空间，也可能是直接内存，指错方向就会白查一夜。对象在新生代的 Eden 分配，靠一次次存活年龄往上爬，最终晋升老年代，而各种回收器对这段流程的处理方式并不相同。把运行时区域的分工、可达性判定与常见参数连起来，再学会读一段真实的 GC 日志，调优和排查才算有了依据。

## 运行时内存区域

| 区域 | 线程私有 | 存什么 | 溢出异常 |
|---|---|---|---|
| 程序计数器 | 是 | 当前字节码指令地址 | 不会溢出 |
| 虚拟机栈 | 是 | 栈帧：局部变量表、操作数栈、返回地址 | `StackOverflowError` / `OutOfMemoryError` |
| 本地方法栈 | 是 | native 方法调用 | 同上 |
| 堆 | 否 | 对象实例、数组 | `OutOfMemoryError: Java heap space` |
| 方法区（元空间） | 否 | 类元信息、常量池、静态变量（JDK 8+ 静态变量在堆） | `OutOfMemoryError: Metaspace` |
| 直接内存 | 否 | NIO 的 `DirectByteBuffer` | `OutOfMemoryError: Direct buffer memory` |

两个要点：

- JDK 8 起**永久代被移除**，方法区改由本地内存中的**元空间（Metaspace）**实现。以前常见的 `OutOfMemoryError: PermGen space` 现在是 `Metaspace`。
- 堆是 GC 的主战场，栈是方法调用的上下文，**栈帧随方法调用进出自动释放**，不参与 GC。

## 堆的分代

经典分代模型：

```
┌─────────────────────── 堆 ───────────────────────┐
│  新生代 Young                │  老年代 Old        │
│  ┌──────┬──────┬──────────┐ │                    │
│  │ Eden │ S0   │ S1       │ │   存放长寿对象     │
│  └──────┴──────┴──────────┘ │                    │
└──────────────────────────────────────────────────┘
```

分配与晋升流程：

1. 新对象优先在 **Eden** 分配（`-XX:+UseTLAB` 让每个线程在 Eden 里有自己的小缓冲区，避免争抢）；
2. Eden 满了触发 **Minor GC**，存活对象复制到 Survivor（S0/S1 轮流作为 From/To）；
3. 每次 GC 存活，对象年龄 +1；
4. 年龄达到阈值（默认 15，`-XX:MaxTenuringThreshold`）晋升老年代；
5. **动态年龄判断**：Survivor 中同年龄对象总大小超过 Survivor 一半时，大于等于该年龄的对象直接晋升；
6. 大对象（超过 `-XX:PretenureSizeThreshold`）直接在老年代分配，避免在 Survivor 之间来回复制；
7. 老年代不足触发 **Full GC**，通常伴随一次 Minor GC，停顿明显更长。

为什么分代：绝大多数对象「朝生夕灭」，新生代用复制算法成本极低；老年代对象存活率高，用标记-清除或标记-整理更合适。

## 三种基本算法

| 算法 | 做法 | 优点 | 缺点 | 用在哪 |
|---|---|---|---|---|
| 标记-清除 | 标记存活，清除其余 | 不移动对象 | 产生碎片 | CMS 老年代 |
| 复制 | 存活对象复制到另一块 | 无碎片，分配只需指针移动 | 浪费空间 | 新生代 |
| 标记-整理 | 标记后把存活对象向一端压缩 | 无碎片 | 移动成本高 | 老年代（Serial Old、G1 的回收） |

## 常见垃圾回收器

| 回收器 | 分代 | 并发 | 停顿目标 | 适用 |
|---|---|---|---|---|
| Serial / Serial Old | 新生代/老年代 | 否 | 无 | 小内存、客户端 |
| ParNew | 新生代 | 并发标记 | 低 | 曾配 CMS |
| Parallel Scavenge / Parallel Old | 两者 | 否（并行） | 高吞吐优先 | 批处理 |
| CMS | 老年代 | 并发标记 | 低停顿 | JDK 9 弃用、14 移除 |
| G1 | 两者 | 并发标记 | 可设 `MaxGCPauseMillis` | JDK 9 起默认 |
| ZGC | 不分代（JDK 21 起支持分代） | 并发 | 亚毫秒级 | 大堆、低延迟 |
| Shenandoah | 两者 | 并发 | 低 | 低延迟（部分发行版） |

G1 的核心思路是把堆切成大小相等的 **Region**（1MB–32MB），逻辑上仍有 Eden/Survivor/Old，但物理上不连续。GC 时优先回收「垃圾最多」的 Region（Garbage First），所以能给出可预期的停顿时间。Region 中还有一类 **Humongous** 区域，用于存放大对象（超过 Region 一半）。

ZGC 用染色指针（colored pointers）和读屏障做并发压缩，停顿基本与堆大小无关；代价是需要更多内存和更高的 CPU 开销。

## 一个能看到的 GC 日志

JDK 9 起统一用 `-Xlog`：

```bash
java -Xms2g -Xmx2g \
     -XX:+UseG1GC \
     -XX:MaxGCPauseMillis=200 \
     -Xlog:gc*,gc+heap=debug,gc+age=trace:safepoint=info:file=gc.log:time,uptime,level,tags \
     -jar app.jar
```

日志里关注几个字段：

```
[2.345s][info][gc] GC(0) Pause Young (Normal) (G1 Evacuation Pause) 25M->4M(512M) 12.345ms
```

- `25M->4M(512M)`：回收前占用 → 回收后占用（堆总容量）；
- `12.345ms`：这次停顿耗时；
- 如果频繁出现 `Pause Full (G1 Compaction Pause)` 且耗时长，说明有晋升失败或堆不足。

老版本参数（JDK 8 及以前）是 `-XX:+PrintGCDetails`、`-XX:+PrintGCDateStamps`，写脚本分析日志时注意版本差异。

## 常见调优参数

```bash
# 堆固定，避免动态扩缩带来的抖动
-Xms4g -Xmx4g

# 元空间上限，防止无限增长
-XX:MaxMetaspaceSize=512m

# 直接内存上限（默认等于最大堆）
-XX:MaxDirectMemorySize=1g

# G1 停顿目标（软目标，不保证达到）
-XX:MaxGCPauseMillis=200

# 并行 GC 线程数
-XX:ParallelGCThreads=8

# 发生 OOM 时导出堆快照，便于事后分析
-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/var/log/app/heapdump.hprof

# 打印带类加载信息的 GC 原因
-Xlog:gc+ergo=debug
```

## 排查思路

**现象：频繁 Full GC 且回收效果很差（回收后占用没降）。** 大概率是内存泄漏或有大量常驻对象。做法：`jmap -histo:live <pid>` 看对象直方图，`jmap -dump` 导出 hprof 用 MAT 分析支配树，找最大的 retained heap。

**现象：`Metaspace` OOM。** 常见于动态生成类（反射代理、Groovy 脚本、热加载），检查是否有类加载器泄漏——静态字段持有 ClassLoader 引用会让整个类加载器无法回收。

**现象：`StackOverflowError`。** 递归太深或栈帧过大，检查递归是否有终止条件，必要时 `-Xss` 调大（但根本解法是改迭代）。

**现象：GC 停顿长但堆占用不高。** 可能是年轻代过大导致单次回收范围太大，或者有 humongous 对象频繁触发并发周期。

诊断命令速查：

```bash
jps -l                              # 列出 Java 进程
jstat -gcutil <pid> 1000            # 每秒打印各区使用率与 GC 次数
jstack <pid>                        # 线程栈，排查死锁
jcmd <pid> GC.heap_info             # 各代容量与占用
jcmd <pid> VM.flags                 # 查看最终生效的 JVM 参数
```

## GC Roots 与可达性分析

JVM 判定对象存活用的是**可达性分析**：从一组根对象出发，沿引用链能走到的对象存活，走不到的可回收。GC Roots 包括：

- 虚拟机栈中局部变量表引用的对象；
- 方法区中静态属性引用的对象；
- 方法区中常量引用的对象；
- 本地方法栈中 JNI 引用的对象；
- 活跃线程、同步监视器持有的对象。

这里有几个实践推论：

**长生命周期的集合会「钉住」大量对象。** 一个静态 `HashMap` 做缓存，key 不放出去，value 里的对象就永远不会被回收。缓存必须有过期策略（Caffeine、Guava Cache），否则就是内存泄漏。

**`ThreadLocal` 要记得 `remove`。** 线程池里的线程长期存活，`ThreadLocalMap` 的 key 是弱引用但 value 是强引用，`remove` 不调用，value 就一直挂在池化线程上。这是线上 OOM 的常见来源。

**内部类持有外部类引用。** 非静态内部类会隐式持有外部类实例，一个被长期存活的内部类对象引用，就会把整个外部类连同它引用的所有对象一起钉住。

## G1 的回收过程

G1 的一轮回收分成几个阶段，理解它有助于读懂日志：

| 阶段 | 是否停顿 | 做什么 |
|---|---|---|
| 初始标记 | 停顿（借 Minor GC 完成） | 标记 GC Roots 直接关联的对象 |
| 并发标记 | 并发 | 遍历整个对象图 |
| 最终标记 | 停顿 | 处理 SATB 缓冲区中的引用变化 |
| 筛选回收 | 停顿（并行） | 选垃圾最多的 Region 复制存活对象 |

并发标记期间应用线程还在跑，引用会变化，G1 用**原始快照（SATB）** 和写屏障来记录变化，保证不漏标。这个阶段的成本跟堆中存活对象量成正比，所以「堆越大，并发标记越久」，这也是大堆下 G1 表现不如 ZGC 的原因。

## 常见误解

- **「调大堆就能解决问题」**：堆越大单次 GC 停顿越长，而且不会修掉内存泄漏。
- **「`System.gc()` 能立刻回收」**：只是建议，G1 默认会忽略 `System.gc()`（需 `-XX:+ExplicitGCInvokesConcurrent` 或直接禁掉）。
- **「对象一定在 Eden 分配」**：逃逸分析可能把对象直接分配在栈上（标量替换），TLAB 也会改变实际地址。
- **「引用计数」**：JVM 不用引用计数，用可达性分析 + GC Roots 判定存活。

## 参考资料

- 《深入理解 Java 虚拟机》（第 3 版）· 周志明
- Oracle 官方文档：Java HotSpot VM Options、Garbage First Garbage Collector Tuning
- Oracle 官方文档：HotSpot Virtual Machine Garbage Collection Tuning Guide
- JEP 439：Generational ZGC
