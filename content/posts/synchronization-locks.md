---
title: 锁与原子操作：自旋锁、互斥锁与 CAS
slug: synchronization-locks
date: 2026-08-25
description: 从 race condition 的本质出发，讲清 test-and-set、CAS、自旋锁与互斥锁的实现取舍，以及锁的开销、粒度与公平性问题。
category: 操作系统
tags: [锁, 并发, 操作系统]
seeAlso: [futex-and-mutex, condition-variables-semaphores, deadlock, concurrency-bugs]
aliases: [自旋锁, 互斥锁, CAS, 原子操作]
---

两个线程各自把同一个计数器加一万次，最后的数值常常不到两万——问题不在代码写错，而在一次自增被拆成了读、加、写三步。这类 bug 复现性极差，往往压测时才冒出来。这篇从硬件提供的原子指令讲起，比较自旋锁、互斥锁与读写锁各自适合什么场合，再谈粒度、公平性与开销该怎么量。

## 先看问题：为什么需要锁

两个线程各执行 `counter++` 一万次，最后结果几乎必然小于两万。因为 `counter++` 不是一步：它是「读内存 → 加一 → 写回」三条指令的序列。两个线程的序列可以交错：

```
线程 A                     线程 B
读 counter (=100)
                           读 counter (=100)
加一 (101)
                           加一 (101)
写回 100 位置 (101)
                           写回 100 位置 (101)
```

两次自增，一次生效。这就是**竞态条件（race condition）**：结果依赖执行交错的顺序。而执行交错是不确定的，所以 bug 是**概率性**的——测试一万次可能都不出现，压测时每秒出现。这类问题的可怕之处在于可复现性极差。

解法分两派：一是让指令序列**不可分割**（互斥，用锁）；二是让操作本身就**原子的**（原子指令、无锁数据结构）。两派都要依赖硬件提供的原子指令，所以从硬件讲起。

## 硬件给了什么：test-and-set 与 CAS

单核时代靠「关中断」就能构造临界区，多核下行不通（关不掉别的核）。现代 CPU 提供原子的读-改-写指令：

| 指令 | 语义 | 典型用途 |
|---|---|---|
| test-and-set | 原子地「写入 1，返回旧值」 | 构建自旋锁的最小原语 |
| compare-and-swap (CAS) | 值等于预期才写入，返回是否成功 | 无锁算法的通用原语 |
| fetch-and-add | 原子地加并返回新值 | 计数器、票据锁 |
| LL/SC（load-linked/store-conditional） | 成对的「条件写」，任意读改写都能表达 | RISC-V、ARM 的做法 |

CAS 在 x86 上是 `lock cmpxchg`。`lock` 前缀的含义是：这条指令对缓存行**独占**（现代实现是缓存锁定，不是锁总线），别的核同时访问同一地址要等它完成。这就是原子的全部秘密：**硬件帮你把读和写变成不可分割的一步**。

C++ 里的标准写法：

```cpp
// 计数器：CAS 自旋，争用高时开销大
std::atomic<int> counter{0};
void increment() {
    int old = counter.load(std::memory_order_relaxed);
    while (!counter.compare_exchange_weak(old, old + 1)) {
        // 失败说明有人抢先改了，old 已被更新为新值，直接重试
    }
}
```

CAS 的局限（无锁算法绕不开的问题）：一次只能覆盖一个地址；多个地址要一致更新时 CAS 不够用。要么用双宽度 CAS（很少可用），要么退回锁，要么重新设计让状态收敛到单个字（版本号 + 指针）。

## 自旋锁：最简单也最贵

有了 test-and-set，锁的实现一行都不差：

```c
typedef struct { atomic_int flag; } spinlock_t;

void spin_lock(spinlock_t *l) {
    while (atomic_exchange(&l->flag, 1) == 1)
        ;   // 拿到之前一直转
}
void spin_unlock(spinlock_t *l) {
    atomic_store(&l->flag, 0);
}
```

这个朴素版本的问题不是正确性，而是**总线流量**：每个核都在高频写同一缓存行，缓存一致性协议被刷爆，持锁者反而被拖慢。真实实现是 **test-and-test-and-set（TTAS）**：先自旋读（读可以缓存在本地缓存行，不产生总线流量），观察到 0 才真正做一次 test-and-set。再进一步，**指数退避**（失败后先睡一小段时间，逐次翻倍）能显著降低争用下的开销。Linux 内核的 qspinlock 更进一步，让等待者排队成链，每个核只自旋在一个专属缓存行上。

自旋锁的正确使用场景非常窄：**临界区极短，且确定持锁者很快会释放**。内核里中断处理路径用它（不能睡眠）；用户态几乎不该手写自旋锁，除非明确知道锁的持有时间是纳秒级。

## 互斥锁：竞争时让出 CPU

如果临界区较长，或者拿不到锁可能等很久，自旋就是浪费——该让出 CPU 让别人干活。这就是互斥锁（mutex）：拿不到就**睡眠**，被唤醒后再试。

睡眠与唤醒需要内核参与，这正是 Linux futex（fast userspace mutex）的用武之地：

- **快路径在用户态**：先 CAS 一次，拿到锁根本不进内核，开销与自旋锁同量级；
- **慢路径才进内核**：拿不到锁，通过 `futex(FUTEX_WAIT)` 睡在内核的等待队列上；释放方通过 `futex(FUTEX_WAKE)` 唤醒。

pthread mutex / C++ `std::mutex` / Java `synchronized`（偏心锁之后）底层都是这个结构。glibc 的 pthread_mutex 还有个**自适应**变体：先自旋几十次（赌持锁者马上释放），赌输了再睡眠——这是生产环境里两种策略的工程折中。

自旋与睡眠的对比：

| | 自旋 | 睡眠（互斥） |
|---|---|---|
| 拿不到锁时 | 空转烧 CPU | 让出 CPU，近乎零开销 |
| 唤醒延迟 | 无 | 微秒级（要等调度） |
| 适用临界区 | 纳秒级 | 微秒以上 |
| 能否用于可能睡眠的代码 | 不能（自旋时不能让出） | 可以 |
| 内核依赖 | 无（纯用户态可实现） | 需 futex 或类似机制 |

一个容易判断错的点：**临界区里的代码行数不等于时间**。临界区里若有一次缓存未命中的内存访问，实际持锁时间已经从纳秒变成百纳秒级；若有函数调用走进未知路径，直接当长临界区处理。写锁时把临界区缩到「只改共享数据」，IO、日志、大计算都放外面。

## 读写锁：读多写少的优化

读操作不修改数据，理论上可以并行。读写锁允许任意多的读者同时进入，写者独占。但读写锁有两个实际问题：

- **写者饥饿**：读者源源不断，写者永远插不进去。解法是「写优先」：有写者等待时，新读者也排队。代价是读者吞吐下降。
- **缓存行弹跳**：读写计数本身是共享变量，核数多时读者之间也在争这一个缓存行。极端情况下读写锁比普通 mutex 还慢。

当读临界区极短时，更好的选择往往是**seqlock**（写者递增版本号，读者读前后版本号不一致则重读，完全不阻塞）或者干脆用不可变数据 + 原子替换指针（RCI/RCU 思路）。Linux 内核大量使用 RCU 正是因为读端几乎零开销。

## 锁的度量：开销、粒度与公平性

工程上关于锁的三个决策：

**开销**。无竞争的 mutex 拿放一次约 20ns；有竞争时，自旋锁的「忙等 × 核数」或互斥锁的「睡眠 + 唤醒 + 两次上下文切换」都能到微秒级。所以第一优化永远是**减少竞争**，而不是换更快的锁。

**粒度**。粗粒度（一把大锁）简单但竞争集中；细粒度（分片锁、每对象一把锁）并发度高但容易死锁、内存开销大、代码难写。经验路径：从粗粒度开始，profile 找到热点，再针对性拆分。不要一开始就做精细的锁设计，多数程序根本没到那个量级。

**公平性**。抢锁成功与否取决于运气，可能同一个线程总是失败（饥饿）。票锁（ticket lock，fetch-and-add 发号）能保证 FIFO 公平，代价是缓存行传播路径固定，高争用下吞吐不如 MCS 这类每核自旋的排队锁。Linux qspinlock 在公平与吞吐间做了层次化设计。

验证与观测的手段：

```bash
# 统计程序中 futex 睡眠的次数（大量 FUTEX_WAIT 说明锁竞争激烈）
perf lock record -p <pid> && perf lock report

# 查看进程在 futex_wait 上的时间占比
perf top -e syscalls:sys_enter_futex

# 简单的计数器竞争对比实验（两个线程各加 1 千万次）
# python: 纯自旋 CAS 会比 threading.Lock 慢还是快？临界区太短时自旋赢
python -c "
import threading, time
N = 10_000_000
c = 0
lock = threading.Lock()
def work():
    global c
    for _ in range(N):
        with lock:
            c += 1
t = threading.Thread(target=work); t.start(); work(); t.join()
print(c)"
```

## 常见坑

- **双重检查锁定（DCLP）不写内存屏障就是错的**：看似「先判空再初始化」，但对象构造与指针赋值可能被重排，另一个线程拿到「指针非空但对象没构造完」。C++11 后用函数局部 static 或 `std::call_once`，别手写。
- **锁的顺序不一致导致死锁**：两个锁按不同顺序获取，加多少次测试都未必发现，因为要恰好交错。规则：全局规定锁顺序，或用 `std::scoped_lock(m1, m2)` 这种死锁避免算法一次拿全。
- **自旋锁里调用可能睡眠的函数**：持自旋锁时缺页、`malloc` 触发系统调用都可能让出 CPU，持锁睡眠等于给所有人发停机牌。内核里这直接 panic（`BUG: sleeping function called from invalid context`）。
- **原子变量不等于线程安全**：`std::atomic` 保证单个操作原子，不保证多步逻辑一致。`if (x == 0) x = 1` 即便 x 是 atomic 也有竞态，要用 `compare_exchange` 一口气完成。
- **以为去掉锁就更快**：无锁代码的 CAS 重试在争用下同样烧 CPU，且正确性证明极难。多数业务场景，一把粒度合适的 mutex 胜过手写的无锁结构。
- **忘记锁保护的是数据不是代码段**：换一把名字不同的锁保护同一数据等于没锁；同一把锁保护的代码合并到一个函数里，读代码的人才不会漏加。

## 参考资料

- Operating Systems: Three Easy Pieces（OSTEP）· 第 26~28 章（Concurrency：Threads、Locks、Locked Data Structures）
- 《深入理解计算机系统》（CSAPP）第 12 章 并发编程
- Linux Kernel Documentation：locking/locktypes、futex(2)
- Herlihy & Shavit：The Art of Multiprocessor Programming（无锁算法系统教材）
