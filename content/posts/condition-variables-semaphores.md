---
title: 条件变量与信号量：生产者消费者与读写锁
slug: condition-variables-semaphores
date: 2026-08-21
description: 用生产者消费者讲清条件变量的 wait/signal 语义与虚假唤醒，辨析信号量、条件变量、事件循环各自的适用边界，并剖析读写锁的坑。
category: 操作系统
tags: [条件变量, 信号量, 并发]
---

缓冲区空着的时候，消费者既不该空转烧 CPU，也不能拿走根本不存在的元素，它需要的是「等条件成立再被叫醒」这种能力。要写对这一句，得先弄明白 wait 为什么必须带上那把锁、醒来之后为什么非得重新判断一次、唤醒一个和唤醒全部各自适合什么场合；再把 semaphore 与条件变量对照着看，两种建模方式的边界就很清楚了。末段用条件变量拼出读写锁，并把语义层面的错与实现层面的坑分开。

## 从「轮询」的失败说起

生产者往缓冲区放数据，消费者取。缓冲区空时消费者不该硬转（自旋轮询烧 CPU），也不该取走旧数据（逻辑错误）。需要的原语是：**「条件不满足时睡过去，条件满足时被叫醒」**。

这就是条件变量（condition variable）要解决的问题。它永远和一把锁配合使用，二者缺一不可：锁保护对条件的读写，条件变量提供睡眠与唤醒。

## 生产者消费者：条件变量的标准写法

约定：`mutex` 保护缓冲区，`not_empty`/`not_full` 两个条件变量表达「有数据了」「有空位了」。

```c
pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;
pthread_cond_t not_empty = PTHREAD_COND_INITIALIZER;
pthread_cond_t not_full = PTHREAD_COND_INITIALIZER;
queue_t q;   // 容量有限，比如 16 个槽位

void *producer(void *arg) {
    for (;;) {
        item_t item = produce();
        pthread_mutex_lock(&m);
        while (queue_full(&q))                 // 注意是 while，不是 if
            pthread_cond_wait(&not_full, &m);  // 原子地解锁并睡眠
        queue_push(&q, item);
        pthread_cond_signal(&not_empty);
        pthread_mutex_unlock(&m);
    }
}

void *consumer(void *arg) {
    for (;;) {
        pthread_mutex_t *mm = &m;
        pthread_mutex_lock(mm);
        while (queue_empty(&q))
            pthread_cond_wait(&not_empty, mm);
        item_t item = queue_pop(&q);
        pthread_cond_signal(&not_full);
        pthread_mutex_unlock(mm);
        consume(item);
    }
}
```

两个关键细节，写错就是生产事故：

**为什么 `pthread_cond_wait` 要传锁？** 因为睡眠前必须先释放锁（否则生产者拿不到锁、放不了数据、永远无法唤醒你），而「判断条件 → 释放锁 → 睡眠」必须是原子的——若中间有缝，你在释放锁之后、睡着之前，别人 signal 了，这次唤醒就永远丢失（丢失唤醒，lost wakeup）。`cond_wait` 把「解锁 + 入队睡眠」封装成一步原子操作。

**为什么醒来后要用 `while` 重新判断？** 两个原因：一是**虚假唤醒（spurious wakeup）**——实现上（尤其 futex 底层）允许无 signal 的醒，POSIX 明确允许；二是**唤醒与他人竞争**：醒来后要先拿回锁才能重新检查条件，期间条件可能又被别的消费者消费光了。所以醒后重判是必须的，不是防御性编程。

还有个易漏点：`consume(item)` 放在锁外。放在锁内功能也对，但所有消费者串行化，白白损失并发度。

## signal 与 broadcast 的选择

- `signal`：唤醒**至少一个**等待者。等待的是同质条件（大家都在等「非空」）且一个 item 只能满足一个消费者时用它。
- `broadcast`：唤醒**全部**等待者。等待条件**不同质**时必须用它（比如用单个条件变量同时表达「非空」和「非满」，醒来的每个人各自重判）。

用 signal 但条件不同质，是条件变量最常见的错误之一：消费者 A 等的是「非空」，却被「非满」相关的事件唤醒，signal 恰好只叫醒 A，真正该醒的生产者还在睡——死锁。规则很简单：**一个条件变量对应一个条件**，多个条件就开多个变量，配 broadcast 也只损失一点性能。

## 信号量：另一种建模方式

信号量（semaphore）是一个整数加两个原子操作：`wait`（减一，小于 0 则睡）和 `post`（加一，唤醒等待者）。它由 Dijkstra 引入，天然能表达两件事：

- **互斥**：初值为 1 的二值信号量就是 mutex；
- **资源计数**：初值为 N 的信号量就是「N 个名额」，比如缓冲区的空槽数。

生产者消费者用信号量只要三个变量，连显式判断都省了：

```python
# Python threading 版，语义等价于 POSIX sem_t
import threading, queue
from threading import Semaphore, Lock

empty = Semaphore(16)   # 空槽数
full  = Semaphore(0)    # 已用槽数
mutex = Lock()

def producer():
    while True:
        item = make_item()
        empty.acquire()   # 占一个空槽（没有就睡）
        with mutex:
            q.append(item)
        full.release()    # 已用槽数 +1

def consumer():
    while True:
        full.acquire()    # 等一个已用槽
        with mutex:
            item = q.popleft()
        empty.release()
        use(item)
```

注意 `mutex` 依然需要：信号量只管数量配对，不保护缓冲区数据结构本身。很多人初学时漏掉这把锁，单生产者单消费者碰巧不崩，多对多立刻损坏。

信号量与条件变量的能力对比：

| | 信号量 | 条件变量 |
|---|---|---|
| 表达计数与资源池 | 直接，初值即容量 | 要手工维护计数字段 |
| 表达复杂条件（A 且 B） | 别扭，甚至无解 | 直接写在 while 判断里 |
| 记忆状态 | 有（计数值存着 signal） | 无（signal 时无人等则丢弃） |
| 忘记 signal | 计数不消费，容易察觉 | 唤醒丢失，静默卡死 |
| 典型坑 | 用它做锁（失去所有者概念，解锁的不是加锁者） | 不传锁、用 if 判断 |

工程经验：**简单资源池、限流用信号量；条件涉及多个变量的组合判断，用条件变量**。两者可以混用，但同一块状态别用两套机制管理。

## 条件变量的实现：往下挖一层

`pthread_cond_wait` 在 Linux 上靠 futex 实现：睡在内核地址关联的等待队列上，`signal` 用 `FUTEX_WAKE` 拍醒一个。值得注意的是**signal 时不需要持锁**——POSIX 允许不持锁就 signal，而且有个反直觉的结论：先解锁再 signal 通常更好（醒来的线程不必立刻卡在锁上），代价是允许唤醒与睡下交错的极端序列丢失唤醒。实际上 glibc 的 signal 无论如何都会拍一次 futex，持不持锁主要影响唤醒者的时序。要严格不丢唤醒，就依赖 wait 的「解锁 + 入睡原子性」，这是实现（内核）保证的，不是用户代码保证的。

Go 语言的 channel 本质上是「锁 + 条件变量 + 队列」打包后的语法糖，`select` 语句等价于「同时等多个条件变量」。理解了条件变量，channel 的死锁（所有 goroutine 都在收、没人发）就只是换了形态的老问题。

## 读写锁：条件变量的组合应用

读写锁可以拿条件变量自己搭：计数器记录读者数，写者独占。但它暴露了并发设计里一个更普遍的权衡——读多写少时锁本身的争用反而成为瓶颈：

```python
import threading

class RWLock:
    def __init__(self):
        self._cond = threading.Condition()
        self._readers = 0
        self._writer = False

    def read_acquire(self):
        with self._cond:
            while self._writer:
                self._cond.wait()
            self._readers += 1

    def read_release(self):
        with self._cond:
            self._readers -= 1
            if self._readers == 0:
                self._cond.notify_all()

    def write_acquire(self):
        with self._cond:
            while self._writer or self._readers > 0:
                self._cond.wait()
            self._writer = True
    # write_release 同理，notify_all
```

这份实现揭示了读写锁的固有开销：**读路径也要拿那把内部锁并改共享计数**。当读临界区只有几十纳秒时，读写锁的读比一把普通互斥锁更慢（多两次条件判断和计数维护）。经验值：读临界区要长到「几百条指令」这个量级，读写锁才开始划算。读端真正高频且极短的场合，考虑不可变快照 + 原子换指针（写时复制）或 RCU 思路，读端完全不加锁。

写者饥饿问题也要处理：上面实现里读者源源不断，`_writer` 等待者永远等不到全空。加一个「有写者排队时新读者也 wait」的标志即可，Python 标准库没有内置读写锁，但 `concurrent.futures` 或第三方 `readerwriterlock` 都这么处理。

## 常见坑

- **`if` 判断代替 `while` 重判**：单线程测试全绿，上线偶发取到空数据或崩溃。虚假唤醒是真实存在的，futex 的语义就允许。
- **signal 写在持锁范围外导致丢唤醒**（配合错误实现时）：标准写法是「改状态 → signal → 解锁」或「解锁 → signal」都可以，但绝不能「解锁后改状态再 signal」——改状态必须始终在锁内。
- **用二值信号量当 mutex**：语义允许任何线程 post，等于锁没有所有者，A 加的锁 B 也能解，错误被掩盖到很远的地方。
- **`pthread_cond_timedwait` 用错了时钟**：默认用的是 `CLOCK_REALTIME`，系统时间一跳（NTP 校准或手动改），超时行为全乱。用 `pthread_condattr_setclock` 设成单调时钟。
- **Go channel 的容量当信号量用却忘了 select default**：`ch <- struct{}{}` 满了就阻塞，把限流做成了排队，峰值下内存涨爆。
- **在持锁状态下调用外部回调**：回调里再拿别的锁或做 IO，锁范围失控、死锁概率飙升。回调一律在解锁后调用。

## 参考资料

- Operating Systems: Three Easy Pieces（OSTEP）· 第 30 章（Condition Variables）、第 31 章（Semaphores）
- 《Unix 环境高级编程》（APUE）第 11、15 章 线程与线程控制
- man-pages：pthreads(7)、pthread_cond_wait(3)、sem_overview(7)
- Go 内存模型与 channel 文档（对照条件变量语义）
