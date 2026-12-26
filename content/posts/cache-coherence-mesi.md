---
title: 缓存一致性与 MESI 协议
slug: cache-coherence-mesi
date: 2026-10-25
description: 多核共享内存为什么会不一致，MESI 的状态机如何用总线嗅探和目录协议维持一致性，以及伪共享与内存屏障的由来。
category: 计算机基础
tags: [缓存一致性, MESI, 多核]
---

同一份内存，两个核心各自攥着私有 L1 里的一份，谁有权修改、谁的副本该作废，这个问题只能由硬件协议来回答。先把针对单个地址的一致性与跨地址的可见顺序分开，再进入 write-back 前提下的 MESI 状态机，从共享总线上的嗅探走到目录协议，最后落到缓存行争夺造成的伪共享。这些设计不只解释硬件，也解释了并发代码为什么必须用原子读改写指令。

## 问题从哪来：私有多份副本

单核时代的缓存是透明的：Cache 只是内存的加速副本，程序员不需要知道它存在。多核之后这个前提崩了。每个核心有自己的 L1（通常 32~64 KB，8 路组相联，64 字节行）和 L2，共享 L3。同一条缓存行被复制到多个核心的 L1，一旦某个核心改写它，其它核心的副本就过期了。

这里要区分两个常被混用的概念：

- **缓存一致性（coherence）**：针对**单个地址**，保证所有核心读到的是"最后一次写入的值"，是硬件必须提供的不变式。
- **内存一致性（consistency）**：针对**多个地址的访问顺序**，规定不同核心看到的写入顺序是否一致。x86 是 TSO（强），ARM/RISC-V 是弱序，靠内存屏障补。

MESI 解决前者，内存屏障解决后者，两者都必需且不可互相替代。

| 问题 | 涉及范围 | 解决机制 |
|---|---|---|
| 缓存一致性 | 单个地址的最新值 | MESI / MOESI / 目录协议 |
| 内存一致性 | 多个地址的可见顺序 | 内存屏障、acquire/release |
| 原子性 | 读改写不可分割 | 总线锁、RFO + 原子指令 |

一个典型场景：核心 0 执行 `x = 1`，核心 1 读 x 得到 0。没有一致性协议，核心 1 可能永远读到 L1 里的旧副本。所以**一致性不是性能优化，是正确性前提**。

> 一致性协议保证的最小单位是"一次内存访问的原子性"，不是"一段代码的原子性"。`counter++` 编译成 load-add-store 三条指令，即使每条都一致，两次访问之间仍可能被另一个核心插入写入。这就是为什么需要 `lock inc` / `__atomic_fetch_add` 这类原子读改写指令，而不能靠"缓存是一致的"来推理。

## 写策略：write-through 与 write-back

讲状态机之前要先定写策略。write-through 每次写都同时更新内存和缓存，实现简单，但内存带宽被写流量淹没。现代 CPU 全部用 **write-back**：写只改缓存里的副本，把行标记为脏（dirty），等这行被替换出去时才写回内存。

write-back 省带宽，代价是"内存里可能是旧值"，所以一致性协议必须追踪哪份副本是脏的、谁有权修改。写未命中时还要决定 write-allocate：先把整行读进缓存再改（配合 RFO，见下），而不是绕过缓存直接写内存。对稀疏写的大数组这会带来大量无用读流量，于是有了非临时写（`movntdq`、`_mm_stream_si128`）这类旁路机制。

## MESI 的四个状态

MESI 是四状态的写回失效协议，名字来自四个状态首字母：

| 状态 | 全称 | 本缓存持有 | 内存中的值 | 其它缓存持有 |
|---|---|---|---|---|
| M | Modified | 唯一副本，已修改（脏） | 旧 | 无 |
| E | Exclusive | 唯一副本，干净 | 最新 | 无 |
| S | Shared | 一份干净副本 | 最新 | 可能有多份 |
| I | Invalid | 无效 | — | — |

关键设计是 **E 状态**：核心读入一行时若发现没有别的核心持有它，就标成 E 而不是 S。之后该核心写这行可以直接从 E 变成 M，**不需要发任何总线事务**——这就是"独占访问"的写性能远好于共享访问的原因。没有 E 状态的协议叫 MSI，写之前必须广播失效请求，性能差一截。

状态转移由本地请求（本地读写）和远端请求（嗅探到的他人读写）共同驱动。下面用 `text` 块列清楚，这是理解 MESI 最快的方式：

```text
本地事件（PrRd = 本地读，PrWr = 本地写）：
  I --PrRd--> S 或 E     （若嗅探到其它副本则 S，否则 E）
  I --PrWr--> M          （发 BusRdX/RFO，拿到独占权后写）
  S --PrRd--> S
  S --PrWr--> M          （发 BusRdX，让其它副本失效）
  E --PrRd--> E
  E --PrWr--> M          （静默升级，无需总线事务）
  M --PrRd--> M
  M --PrWr--> M

远端嗅探事件（BusRd = 他人读，BusRdX = 他人写，BusUpgr = 他人升级）：
  M --BusRd-->  S + 写回内存      （把脏数据交给请求方，内存更新）
  M --BusRdX--> I + 写回内存
  E --BusRd-->  S
  E --BusRdX--> I
  S --BusRd-->  S
  S --BusRdX--> I
  M --BusUpgr-> I  （罕见，用于 M 状态下的纯升级请求）
```

写未命中时发出的 `BusRdX` 在 Intel 手册里叫 **RFO（Read For Ownership）**：既是"读"也是"请求独占"，一次事务同时完成取数和失效。已经在 S 状态的行要写则发 `BusUpgr`，它不带数据，只需让别人失效——数据本来就是干净的。这个细节是 MESI 在总线上省带宽的关键。

## 从总线嗅探到目录：规模问题

经典 MESI 靠**嗅探（snooping）**：所有核心挂在一条共享总线上，每个缓存控制器监听总线上的一切事务。实现简单，但广播带宽是 O(N²)——N 个核心，每个都要看到所有事务。这在 4~8 核时代没问题，几十核的服务器上就崩了。

现代服务器 CPU 的 L3 是分片的（每核一片，环形总线或网格互连），嗅探已改成**基于目录（directory-based）**的协议：每个缓存行有一个目录项，记录"哪些核心持有这份副本、谁是 owner"。发请求时先查目录，只给持有者发点对点消息，不用广播。AMD 的 Infinity Fabric 和 Intel 的 mesh 互连都属于这一类。

另一条演化是 MOESI，加了第五个状态 **O（Owned）**：脏数据可以共享出去（其它核拿到 S 副本），但自己保留 owner 身份负责最终写回，于是脏行被多处共享时不必立刻写回内存。AMD 用 MOESI，Intel 用 MESIF——F（Forward）表示"这一份是共享副本中的指定响应者"，避免多个 S 副本同时响应同一请求造成总线冲突。

| 协议 | 状态数 | 关键扩展 | 典型使用者 |
|---|---|---|---|
| MSI | 3 | 无 | 教学、早期实现 |
| MESI | 4 | 独占（E）免总线写 | Intel x86、多数 ARM |
| MOESI | 5 | 脏数据共享（O） | AMD、ARM CCI |
| MESIF | 5 | 指定转发者（F） | Intel 多核互连 |

> 有一件事必须澄清：x86 和 ARM 都保证一致性，但都不保证"跨核的写顺序符合直觉"。x86 的 TSO 保证 store-store 顺序，所以经典的 Dekker 算法在 x86 上碰巧有效；ARM 允许几乎任意重排，同一算法在手机上就会失败。判断并发代码是否正确要看内存模型，不是"缓存是一致的"。

## 伪共享：最容易被忽视的性能杀手

一致性以 64 字节缓存行为单位。如果两个核心分别写同一行里的不同变量，逻辑上毫无冲突，但协议看到的是"同一行被反复争夺"，缓存行在 M/S/I 之间来回弹跳，性能可能比单线程还差一个数量级。这就是**伪共享（false sharing）**。

```c
#include <pthread.h>
#include <stdio.h>
#include <stdatomic.h>

#define N 4

/* 反例：4 个 long 共 32 字节，全部落在同一个 64 字节缓存行 */
struct bad_counters { _Atomic long c[N]; };

/* 正例：每 64 字节一个计数器，保证不共享缓存行 */
struct __attribute__((aligned(64))) pad_slot { _Atomic long c; };
struct good_counters { struct pad_slot slot[N]; };

struct bad_counters  bad;
struct good_counters good;

void *worker_bad(void *arg) {
    int id = *(int *)arg;
    for (long i = 0; i < 20000000L; i++)
        atomic_fetch_add_explicit(&bad.c[id], 1, memory_order_relaxed);
    return NULL;
}

void *worker_good(void *arg) {
    int id = *(int *)arg;
    for (long i = 0; i < 20000000L; i++)
        atomic_fetch_add_explicit(&good.slot[id].c, 1, memory_order_relaxed);
    return NULL;
}
```

用 `perf stat -e cache-misses,L1-dcache-load-misses` 对比两组数字，差距往往在 3~10 倍，而代码逻辑完全一样。C11 的标准写法是 `alignas(64)`，Java 对应 `@Contended` 或填充 7 个 long，C++ 用 `std::hardware_destructive_interference_size`。更隐蔽的一种是"读端伪共享"：一个线程写某个计数器，另一个线程频繁读它，写端的 store 反复让读端副本失效，读端每次都 miss。解决办法是把值缓存到局部变量，或用 per-core 数组汇总。

## 工程视角：一致性的成本

把上面几条串起来，可以得到一些能直接指导优化的结论：

第一，**减少跨核写同一个缓存行**。分片（sharding）不只为避免锁，也为避免一致性流量。LMAX Disruptor 的"序号 + 填充"就是这个思路。

第二，**用 relaxed 原子代替默认顺序**。`memory_order_seq_cst` 会生成 `lock` 前缀或 `mfence`，Skylake 上一条 `mfence` 的延迟有几十个周期。只用原子性、不需要顺序性的计数器用 `memory_order_relaxed` 可省掉全部屏障。

第三，**注意 NUMA**。多路服务器上内存挂在某个 CPU 的内存控制器下，跨插槽访问要走 UPI/QPI，延迟是本地访问的 1.5~2 倍。一致性在 NUMA 下依然成立，但代价由互连承担。`numactl --localalloc` 或线程亲和性绑定能显著改善。

第四，**不要用"缓存行对齐"当性能银弹**。填充让数据占更多 L1 空间、更多 TLB 页，本来就放不下时反而更差。先用 perf 测量再决定填充粒度。

第五，**自旋等待要加退避**。自旋锁抢锁失败时会不断发 RFO，把缓存行从持有者手里抢来抢去，形成"缓存行乒乓"。加 `pause` 指令或指数退避，能让持锁者更快完成临界区。

> 一致性协议对程序员是透明的，但它的代价不透明。判断一段多线程代码是否高效，第一步不是看算法复杂度，而是问"这个循环里有没有反复写同一个缓存行"。

理解了 MESI 的四个状态和 RFO 这个动作，就能解释很多"看起来应该很快却慢得离谱"的多线程代码：单线程数 10 亿次只要一秒，四线程各数 10 亿次却要 10 秒——不是核不够多，是缓存行被抢成了乒乓球。

## 参考资料

- Mark D. Hill, James R. Larus · Cache Coherence Protocols（IEEE Computer, 1999）
- 《计算机体系结构：量化研究方法》· Hennessy & Patterson，第 5 章 多核与线程级并行
- 《深入理解计算机系统》· Bryant & O'Hallaron，第 6 章 存储器层次结构、第 12 章 并发编程
- Intel 64 and IA-32 Architectures Optimization Reference Manual · 第 11 章（一致性成本与伪共享测量）
