---
title: Java 并发：JUC 与 AQS 的实现骨架
slug: java-juc-aqs
date: 2026-10-23
description: 拆解 AQS 的 state 与 CLH 变体队列、独占与共享两种获取模式，并串起 ReentrantLock、Condition、线程池等 JUC 组件的实现关系。
category: 编程语言
tags: [Java, 并发, AQS]
seeAlso: [synchronization-locks, go-concurrency, jvm-memory-and-gc, futex-and-mutex]
aliases: [AQS, JUC, AbstractQueuedSynchronizer]
---

翻开 JUC 的源码，可重入锁、信号量、倒计时门闩、线程池里的工作线程，背后都站着同一个类。它把并发同步的共性抽成两件东西：一个整型状态量，和一群等着这个状态变化的线程；改状态、排不上队、被唤醒，这些流程由父类统一处理，子类只需重写几个钩子。顺着 state 与 CLH 变体队列把获取和释放走一遍，独占与共享两种模式的差别、公平与非公平的取舍，就不再是零散的知识点。

## AQS 解决什么问题

`AbstractQueuedSynchronizer`（AQS）是 JUC 的骨架：`ReentrantLock`、`Semaphore`、`CountDownLatch`、`ReentrantReadWriteLock`、`ThreadPoolExecutor.Worker`、`FutureTask` 都在它上面实现。

它抽象出的共性问题是：**一个整型状态量 + 一组等待该状态的线程**。具体同步器的语义各不相同，但「如何原子地改状态、改不动时怎么排队、状态变了怎么唤醒」这三件事可以统一。

AQS 用两个核心字段承载它：

| 组成 | 作用 | 关键细节 |
|---|---|---|
| `volatile int state` | 同步状态 | 具体含义由子类定义：锁重入次数、信号量许可数、latch 计数 |
| CLH 变体双向队列 | 存放等待线程 | 每个线程是一个 `Node`，含 `waitStatus`、`prev`、`next`、`thread` |
| `exclusiveOwnerThread` | 独占模式下记录持有者 | 用于重入判断 |
| `ConditionObject` | 条件队列 | 单向链表，节点从同步队列转移而来 |

> AQS 的设计取向是「模板方法」：父类实现排队、阻塞、唤醒、取消的复杂逻辑，子类只重写 `tryAcquire`、`tryRelease`、`tryAcquireShared`、`tryReleaseShared` 等少数钩子，用 `state` 表达自己的语义。

## 获取与释放的主流程

以独占锁为例，`acquire(int arg)` 的骨架：

```java
// AQS 的核心流程（简化，去掉中断与取消处理的细节）
public final void acquire(int arg) {
    if (!tryAcquire(arg) &&                       // 快路径：直接抢
        acquireQueued(addWaiter(Node.EXCLUSIVE), arg))  // 慢路径：入队后阻塞
        selfInterrupt();
}

// 子类只需要实现这个钩子：ReentrantLock 的 NonfairSync 版本
protected final boolean tryAcquire(int acquires) {
    final Thread current = Thread.currentThread();
    int c = getState();
    if (c == 0) {
        if (compareAndSetState(0, acquires)) {     // CAS 抢锁
            setExclusiveOwnerThread(current);
            return true;
        }
    } else if (current == getExclusiveOwnerThread()) {
        setState(c + acquires);                    // 重入：state 自增
        return true;
    }
    return false;
}
```

`acquireQueued` 里，线程入队后会自旋检查前驱是不是 head：是 head 才有资格再试一次 CAS，否则通过 `LockSupport.park(this)` 挂起。这把「排队」变成了一个由前驱节点负责通知的链式唤醒结构，避免了所有等待线程一起被唤醒的惊群。

`release` 则相反：`tryRelease` 成功（state 归零）后唤醒 head 的后继节点，后继节点被 unpark 后重新尝试获取。

## 独占与共享两种模式

`Semaphore`、`CountDownLatch`、读锁用的是共享模式，区别在于释放时唤醒后继的方式：

| 模式 | 代表组件 | state 含义 | 释放行为 |
|---|---|---|---|
| 独占 Exclusive | `ReentrantLock`、写锁 | 重入次数 | 唤醒下一个节点 |
| 共享 Shared | `Semaphore`、`CountDownLatch`、读锁 | 剩余许可数 / 计数 | 向后传播唤醒，可能连续唤醒多个 |
| 组合 | `ReentrantReadWriteLock` | 高 16 位读、低 16 位写 | 读写互斥、读读共享 |

共享模式里有个容易忽略的点：`doReleaseShared` 用 `PROPAGATE` 状态处理「唤醒过程中又有新线程加入」的竞争，保证传播不丢失。读锁的高并发性能就靠这个传播机制。

```java
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class AqsDemo {
    private static int count = 0;
    private static final ReentrantLock lock = new ReentrantLock();
    private static final Condition notFull = lock.newCondition();

    public static void main(String[] args) throws InterruptedException {
        // 1. ReentrantLock：公平与非公平只差在 tryAcquire 里是否检查 hasQueuedPredecessors()
        lock.lock();
        try {
            count++;                       // 临界区
        } finally {
            lock.unlock();                 // 必须在 finally 里释放
        }

        // 2. Condition：把线程从同步队列搬到条件队列等待，signal 时再搬回来
        lock.lock();
        try {
            notFull.await(1, TimeUnit.SECONDS);   // 释放锁并等待，被唤醒后重新抢锁
        } finally {
            lock.unlock();
        }

        // 3. Semaphore：共享模式，state 就是许可数
        Semaphore sem = new Semaphore(3);
        sem.acquire();
        try { /* 最多 3 个线程同时进入 */ } finally { sem.release(); }

        // 4. CountDownLatch：state 是剩余计数，await 阻塞，countDown 递减
        CountDownLatch latch = new CountDownLatch(2);
        latch.countDown();
        latch.countDown();
        latch.await();

        System.out.println("count=" + count);
    }
}
```

## 公平锁与非公平锁的取舍

`ReentrantLock` 默认非公平。两者的差别不在排队逻辑，而在 `tryAcquire` 里那一次 CAS 之前是否检查队列：

- **非公平**：新来的线程直接 CAS 抢，抢到就插队。吞吐更高（减少线程切换），但可能造成队列里线程长时间饥饿；
- **公平**：先 `hasQueuedPredecessors()`，有前驱就必须排队。顺序有保证，但每次获取都要唤醒、切换，吞吐通常低不少。

`synchronized` 的锁升级（偏向锁、轻量锁、重量锁）在 JDK 15 起偏向锁被废弃（JEP 374），JDK 18 起进一步精简。现代 JDK 里 `synchronized` 已经足够快，简单互斥优先用它，需要 `tryLock`、可中断、超时、多条件队列时才用 `ReentrantLock`。

> 选择顺序建议：能用 `synchronized` 就不上 `ReentrantLock`，能用 `ReentrantLock` 就不上 `StampedLock`。每往上一层，可读性和出错概率都变差；`StampedLock` 的乐观读虽然快，但它不可重入、不支持 `Condition`，用错会直接死锁。

## 阻塞与唤醒的底层

AQS 的挂起和唤醒由 `LockSupport` 完成，它是对 `Unsafe.park`/`unpark` 的包装。理解 `park` 的语义对看源码很关键：

- `park()` 阻塞当前线程，直到被 `unpark`、被中断、或 `parkNanos` 超时；
- `unpark(thread)` 给指定线程发一个「许可」，许可是**一次性的**，重复 `unpark` 不会累积；
- 如果 `unpark` 先于 `park` 发生，`park` 会立刻返回。这个「先发许可」的特性正是 AQS 能避免丢唤醒的基础。

AQS 的节点状态 `waitStatus` 就是为这套协作准备的：`SIGNAL`（-1）表示后继节点需要被唤醒，`CANCELLED`（1）表示节点因超时或中断取消，`CONDITION`（-2）表示节点在条件队列上。释放锁时只有看到后继是 `SIGNAL` 才会 `unpark`，否则只做状态传播，减少不必要的唤醒。

## 从 AQS 推导其他组件

掌握 AQS 之后，可以自己推导出 JUC 里绝大多数组件的实现要点，而不是逐个记忆：

- `ReentrantReadWriteLock` 把 `state` 拆成高低 16 位，读锁用共享模式、写锁用独占模式，所以读读可并发、读写与写写互斥；
- `StampedLock` 干脆不走 AQS，自己维护一个版本号加等待链表，支持乐观读，代价是不可重入；
- `FutureTask` 用一个 `state` 表示任务状态（NEW、COMPLETING、NORMAL、EXCEPTIONAL、CANCELLED），`get()` 就是阻塞等待状态变化；
- `SynchronousQueue` 的公平模式直接复用 AQS 的队列做线程间握手，所以它没有容量，`put` 必须等到有人 `take`。

这也解释了 AQS 的一个工程价值：读它的成本是一次性的，收益是「JUC 里所有锁的语义都可以用同一套模型解释」。面试里问「AQS 原理」，答出 state、队列、模板方法三点就够了，剩下的是细节。

## 常见坑

**忘记在 `finally` 里 `unlock`。** 临界区抛异常就永久持锁，其他线程全部挂死。`lockInterruptibly()` 抛出 `InterruptedException` 时同样要走 `finally`。

**`Condition.await()` 必须放在循环里。** 规范写法是 `while (!条件) condition.await();`。被 `signal` 唤醒不等于条件成立——可能有其他线程先抢走了资源，也可能发生虚假唤醒。

**`await` 与 `signal` 用错了锁对象。** `Condition` 由特定 `Lock` 创建，调用 `await`/`signal` 前必须持有那把锁，否则抛 `IllegalMonitorStateException`。

**把 `synchronized` 和 `ReentrantLock` 混着保护同一个资源。** 两套锁互不感知，等于没有互斥。一个资源只该有一种锁。

**`Semaphore` 的 `release()` 在 `acquire()` 之前调用。** 许可数会超过初始值，破坏限流语义。`release` 必须与成功 `acquire` 配对，放在 `finally` 里。

**`CountDownLatch` 不可重用。** 计数归零后无法重置，需要重复使用就用 `CyclicBarrier`（可循环）或 `Phaser`（可动态注册参与者）。

**读锁不能升级为写锁。** `ReentrantReadWriteLock` 里持有读锁再申请写锁会死锁；需要先释放读锁再取写锁，或使用 `StampedLock` 的转换方法（同样要小心）。

## 与线程池的关系

`ThreadPoolExecutor` 的核心参数里也有一个状态量：`ctl` 把线程数（低 29 位）与运行状态（高 3 位）打包进一个 `AtomicInteger`，这正是 AQS 思想的同类手法——用 CAS 修改一个整数来表达复合状态。

线程池与 AQS 的工程对应关系：

| 问题 | 线程池的处理 | AQS 的处理 |
|---|---|---|
| 资源不足时排队 | `workQueue` 阻塞队列 | CLH 变体队列 |
| 等待者如何被唤醒 | 任务入队后 `signalNotEmpty` | 前驱释放时 `unpark` 后继 |
| 状态如何原子变更 | `ctl` 的 CAS | `state` 的 CAS |
| 超时控制 | `poll(keepAlive, unit)` | `tryAcquireNanos` |

理解这一层共性后，看 JUC 源码时就不必逐个类重新建立心智模型，只要问「state 代表什么、谁在排队、谁来唤醒」这三个问题就够了。

## 参考资料

- Java SE 官方 API 文档：`java.util.concurrent.locks.AbstractQueuedSynchronizer`、`java.util.concurrent` 包说明
- Doug Lea，The java.util.concurrent Synchronizer Framework（AQS 作者论文）
- 《Java 并发编程实战》（Brian Goetz 等）
- JEP 374：Deprecate and Disable Biased Locking
