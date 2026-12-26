---
title: futex 与互斥锁的实现
slug: futex-and-mutex
date: 2026-10-24
description: 互斥锁为何要进内核，futex 又如何把加锁留在用户态。从 fast path 讲到 PI 与哈希桶，看清锁的代价结构。
category: 操作系统
tags: [futex, 锁, Linux]
---

多数情况下抢一把互斥锁的临界区只有几十条指令，可一次系统调用就要几百纳秒到一微秒——为了这点工作进内核，代价高得不成比例。futex 的办法是把锁的状态留在用户态，只在真正需要睡眠和唤醒时才陷入内核，内核甚至不关心那个整数代表什么锁。这篇沿着无竞争的三条指令往下走，讲到内核的哈希桶、优先级反转与 PI，把锁的开销结构拆开来看。

## 一把锁要花多少代价

在单核时代，互斥锁可以用一个原子变量加自旋实现：抢不到就原地打转，等持有者放锁。这个方案在多核、有抢占的系统上行不通——如果持有者被调度出去，自旋的线程就白白烧掉整个时间片，甚至因为优先级反转导致谁都无法推进。

所以锁必须能**睡眠**。而"睡眠"这件事只有内核能提供：把线程从运行队列里摘掉、让出 CPU、等条件满足后再放回队列。于是有了第一代方案：`mutex_lock` 直接进内核，内核维护一个等待队列，抢不到就挂上去。

问题是：**绝大多数加锁都没有竞争**。一个典型服务里，锁的临界区往往只有几十条指令，而一次系统调用在 2010 年前后是几百纳秒到一微秒。为了一个本可以瞬间完成的操作付出系统调用的代价，很不划算。

futex（Fast Userspace Mutex）就是来解决这个矛盾的。

> futex 的核心思想一句话就能说完：**把锁的状态放在用户态，只在需要睡眠和唤醒时才进入内核**。内核只提供一个"等待队列 + 唤醒"的机制，不关心锁的语义——它甚至不知道用户态那个整数代表的是互斥锁、读写锁还是条件变量。

## fast path：三条指令

看 glibc 里 `pthread_mutex_lock` 在无竞争时做了什么：

```c
/* glibc nptl/pthread_mutex_lock.c 的思路简化 */
int __pthread_mutex_lock(pthread_mutex_t *mutex)
{
    /* 1. 尝试把状态从 0 原子地改成 1（加锁） */
    if (atomic_compare_exchange_weak(&mutex->__data.__lock, 0, 1)) {
        return 0;                    /* 拿到锁，全程没进内核 */
    }

    /* 2. 有竞争：标记为"有等待者"，然后交给内核睡眠 */
    int old = atomic_fetch_or(&mutex->__data.__lock, FUTEX_WAITERS);
    if (old == 0) { /* 刚好在这瞬间放锁了 */ }

    /* 3. 系统调用：在 &mutex->__data.__lock 这个地址上等 */
    syscall(SYS_futex, &mutex->__data.__lock, FUTEX_WAIT, 1, NULL, NULL, 0);
    return 0;
}
```

`atomic_compare_exchange_weak` 编译出来是 `lock cmpxchg`，一条指令、一次缓存行独占，大约 20 纳秒。这就是 fast path 的全部成本：**没有系统调用，没有内核态切换**。

只有当 `cmpxchg` 失败，说明锁被别人占着，才走慢路径：把状态位置上 `FUTEX_WAITERS` 位（表示"有人要睡了"），然后调 `futex(FUTEX_WAIT)`。内核会把当前线程挂到以这个**用户态地址**为键的哈希桶上，睡眠等待。

放锁时的对称操作：`atomic_exchange(&lock, 0)`，如果返回值里带了 `FUTEX_WAITERS`，说明有等待者，才调 `futex(FUTEX_WAKE, 1)` 唤醒一个。

| 路径 | 触发条件 | 代价量级 | 内核态 |
|---|---|---|---|
| fast path | 锁空闲 | 约 20ns（一条原子指令） | 否 |
| 慢路径 | 锁被占 | 约 1~5μs | 是 |
| 争抢热点 | 多个等待者 | 微秒级 + 调度延迟 | 是 |

## 内核里的 futex

`futex(2)` 系统调用的签名是：

```c
int futex(int *uaddr, int futex_op, int val,
          const struct timespec *timeout,
          int *uaddr2, int val3);
```

内核做的事情比想象的少：

- 根据 `uaddr`（用户态地址）算出哈希桶，`get_futex_key()` 把地址翻译成页帧加偏移，这就是"键"；
- `FUTEX_WAIT`：**先检查 `*uaddr == val`**，不相等就直接返回 `EAGAIN`——这一步是为了防止在"检查锁状态"和"进入睡眠"之间锁已经被放掉，从而错过唤醒（lost wakeup）；
- 相等则挂进等待队列并睡眠；
- `FUTEX_WAKE`：唤醒桶里至多 `val` 个等待者。

这个"比较并睡眠"的原子性是 futex 能正确工作的基础，也是它和其他内核同步原语最大的区别：**语义的正确性由用户态的原子变量保证，内核只保证不丢唤醒**。

> 一个容易混淆的点：futex 的等待队列不是每个锁一个，而是全局哈希的。内核启动时创建一组 `futex_hash_bucket`，按地址哈希取桶，桶里挂 `futex_q` 链表。所以不同地址的 futex 可能落在同一个桶里，出现"伪唤醒"——这就是为什么所有使用 futex 的代码都必须在 `FUTEX_WAIT` 返回后**重新检查条件**，不能假设返回就一定被唤醒到了。

## 优先级反转与 PI futex

普通 futex 有一个经典缺陷：**优先级反转**。低优先级线程持有锁，高优先级线程等锁，中间优先级线程抢占 CPU，导致高优先级线程被无限期阻塞。实时系统里这是致命的。

Linux 提供的解法是 PI futex（Priority Inheritance），用 `FUTEX_LOCK_PI` 和 `FUTEX_UNLOCK_PI`：

```bash
# 用 strace 看一个程序的 futex 调用（-e 过滤，-f 跟线程）
strace -f -e trace=futex,clone,clone3 ./a.out 2>&1 | head -20

# 统计某进程的 futex 调用次数与耗时
strace -c -f -e trace=futex ./a.out
```

PI futex 在内核里维护一张"等待者-持有者"的图，持锁者会临时继承等待者的优先级，直到放锁。代价是内核要处理链式继承和死锁检测（`FUTEX_CMP_REQUEUE_PI` 用于条件变量广播时的 requeue），路径复杂得多，所以只有实时场景才用。

| 变体 | 用途 | 复杂度 |
|---|---|---|
| `FUTEX_WAIT` / `FUTEX_WAKE` | 普通互斥、条件变量 | 低 |
| `FUTEX_REQUEUE` | 广播唤醒，避免惊群 | 中 |
| `FUTEX_WAIT_BITSET` | 带超时、按位掩码唤醒 | 中 |
| `FUTEX_LOCK_PI` / `FUTEX_UNLOCK_PI` | 优先级继承 | 高 |
| `FUTEX_WAIT_MULTIPLE` | 一次等多个地址（5.16+） | 高 |

## 常见坑

- **忘记重查条件**：`FUTEX_WAIT` 返回 0 只表示"被唤醒过"，不表示条件成立。标准写法是 `while (!cond) futex_wait(...)`。这也是 `pthread_cond_wait` 必须放在 `while` 循环里的原因。
- **条件变量用同一个 futex 地址**：`pthread_cond_signal` 的实现是 `FUTEX_WAKE` 唤醒 1 个，而 `pthread_cond_broadcast` 用 `FUTEX_REQUEUE` 把等待者转移到互斥锁的地址上，避免全部唤醒后大部分又睡回去的惊群。自己实现时不要用 wake all。
- **超时用绝对时间**：`FUTEX_WAIT` 的 `timeout` 是相对时间，但 `FUTEX_WAIT_BITSET` 默认是绝对时间（`FUTEX_CLOCK_REALTIME` 可改）。搞混会得到一个立即超时的 bug。
- **不要把 futex 当地址无关的锁**：futex 的键是虚拟地址，锁必须放在共享内存里（`mmap(MAP_SHARED)` 或 `shm_open`），跨进程共享的 futex 要求映射到同一物理页。
- **`FUTEX_WAKE` 唤醒数不是越多越好**：唤醒 N 个线程要付出 N 次调度开销，而最终只有 1 个能拿到锁。这也是为什么所有现代锁都用"逐个唤醒"。
- **`FUTEX_WAIT` 返回 `EAGAIN` 不是错误**：它表示 `*uaddr != val`，锁状态在进内核前后变了，调用者应该重新走 fast path。

> 观测锁竞争最直接的工具是 `perf lock`（需要内核开启 `CONFIG_LOCK_STAT`）和 `strace -c`。前者能给出每个锁的等待时间与次数，后者只能看到 futex 系统调用的总数。如果 `strace -c` 显示 futex 占了绝大多数系统调用，那基本可以确定锁竞争是瓶颈。

## 读写锁与条件变量都是 futex 搭的

值得强调的是，futex 本身不是"锁"，而是一个**等待原语**。glibc 里的读写锁、屏障、信号量、条件变量，底层用的都是同一个 `futex(2)`，只是各自在用户态维护不同的状态字和等待策略。

以条件变量为例，它的状态字里有三个信息：是否有等待者、是否有信号在传递、以及一个序列号。`pthread_cond_signal` 在没有等待者时什么都不做——这个快速判断避免了不必要的系统调用；只有确实有人在等，才调 `FUTEX_WAKE`。而 `pthread_cond_broadcast` 用 `FUTEX_REQUEUE` 把等待者从条件变量的地址**转移**到互斥锁的地址上，这样它们醒来后是在等锁而不是在等条件，避免了"全部唤醒又全部睡回去"的惊群。

自己实现锁时，如果只在 `FUTEX_WAIT` 和 `FUTEX_WAKE` 之间加个计数器，很容易漏掉"信号发生在检查之后、睡眠之前"这个窗口。正确的做法是把"检查条件"和"准备睡眠"合并成一个原子的状态转移，这正是 glibc 里那些看起来复杂的状态位存在的原因。

## 参考资料

- Linux man-pages：`futex(2)`、`futex(7)`（含 FUTEX_LOCK_PI 的说明）
- 《Linux/UNIX 系统编程手册》（TLPI）· 第 30 章 线程同步
- Ulrich Drepper: *Futexes Are Tricky*（论文，讲 futex 语义与常见实现错误）
- Linux 内核源码：`kernel/futex/core.c`、`kernel/futex/pi.c`
