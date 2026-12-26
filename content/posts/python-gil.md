---
title: Python GIL：为什么多线程跑不满多核
slug: python-gil
date: 2026-12-12
description: 全局解释器锁是什么、它保护了什么、为什么 CPU 密集型任务用线程反而更慢，以及多进程、C 扩展释放 GIL、子解释器这些绕开方案。
category: 编程语言
tags: [Python, GIL, 并发]
---

两个线程各算一半的纯计算任务，跑下来往往不比单线程快，甚至更慢——多核机器上只有一个核在忙。原因是一把保护解释器内部状态的全局互斥锁：同一时刻只放一个线程进入解释器。这篇说明它护住了什么、为什么单条语句也不保证原子，再给出绕过它的几条路与多进程的实际代价，最后落到并发方案的选型。

## GIL 是什么

CPython 的解释器用一个**全局互斥锁**（Global Interpreter Lock）保护解释器内部状态：同一时刻只有一个线程能执行 Python 字节码。

这意味着：

- 多线程**不能**让 CPU 密集型代码跑满多核；
- 多线程对 I/O 密集型任务仍然有效，因为等 I/O 时线程会释放 GIL；
- 多进程不受影响，每个进程有独立的解释器和独立的 GIL。

要强调：**GIL 是 CPython 的实现细节，不是 Python 语言规范**。Jython、IronPython 没有 GIL，PyPy 有（行为与 CPython 类似）。日常说的「Python 有 GIL」指的是 CPython。

## GIL 保护了什么

CPython 用引用计数管理内存，`ob_refcnt` 的加减不是原子操作。如果没有 GIL，两个线程同时 `Py_INCREF` 同一个对象就可能丢失计数，导致对象被提前释放。GIL 用一把大锁把这个复杂问题变简单了：

| 需要保护的东西 | 没有 GIL 的风险 |
|---|---|
| 引用计数 | 计数错误、提前释放、use-after-free |
| 内存分配器状态 | 堆损坏 |
| 解释器内部结构 | 竞态、崩溃 |
| 单字节码的原子性 | 单条 `a += 1` 可能被打断（其实有 GIL 也不保证，见下） |

代价是单核性能受限：多核机器上跑一个纯 Python 计算任务，只有一核在忙。

## 一个能复现的对比

```python
import threading, time

def cpu_bound(n):
    total = 0
    for i in range(n):
        total += i * i
    return total

N = 8_000_000

# 单线程
t0 = time.perf_counter()
cpu_bound(N)
print("single:", round(time.perf_counter() - t0, 2))

# 两个线程各做一半
t0 = time.perf_counter()
ts = [threading.Thread(target=cpu_bound, args=(N // 2,)) for _ in range(2)]
for t in ts: t.start()
for t in ts: t.join()
print("threads:", round(time.perf_counter() - t0, 2))
```

在双核以上机器上，`threads` 的时间**通常不会比 `single` 更快**，甚至更慢——线程切换、GIL 争抢都有开销。换成 `multiprocessing` 或者 `concurrent.futures.ProcessPoolExecutor` 才能接近线性加速。

## 切换机制：不是只有「执行完才释放」

CPython 早期用「字节码条数」作为切换条件（`sys.setswitchinterval` 未出现前是 `sys.getcheckinterval()`），3.2 之后改成**时间片**：

```python
import sys
sys.getswitchinterval()      # 默认 0.005 秒（5ms）
sys.setswitchinterval(0.001) # 调小，切换更频繁
```

当前线程持有 GIL 超过这个时间片，就会设置一个「让出」标志，等下一个检查点时释放。所以一个纯计算的 Python 循环**不会永久霸占 GIL**，其他线程有机会拿到。

这也解释了一个现象：Python 多线程做 CPU 密集任务时，CPU 占用率会很高（线程不停抢锁、上下文切换），但吞吐没提升。

## 单条语句也不是原子的

很多人以为「有 GIL，所以 `a += 1` 是线程安全的」，这是错的。`a += 1` 会被编译成多条字节码：读 `a`、加 1、写回。线程可能在中间被切走。

```python
import threading
counter = 0

def worker():
    global counter
    for _ in range(100_000):
        counter += 1     # 不是原子操作

ts = [threading.Thread(target=worker) for _ in range(4)]
for t in ts: t.start()
for t in ts: t.join()
print(counter)   # 常见结果：小于 400000
```

要保证正确性得用 `threading.Lock`，或者用 `queue`、`collections.deque` 这类内部带锁的结构。`deque.append` / `popleft` 在 CPython 里是原子操作，这一点官方文档有说明。

## 什么情况下 GIL 会被释放

理解释放时机比记住结论有用：

| 场景 | 是否释放 GIL |
|---|---|
| 时间片用完 | 释放，其他线程可抢 |
| 阻塞 I/O（socket 读写、文件读写） | 释放，操作完成前不占用 |
| `time.sleep()` | 释放 |
| `threading.Lock.acquire()` 阻塞 | 释放 |
| NumPy 等 C 扩展的数组运算 | 通常释放（由扩展自己决定） |
| 纯 Python 计算 | 只在时间片用尽时释放 |

所以「多线程适合 I/O 密集」不是玄学，而是这些操作在等待时会主动让出。

## 绕过 GIL 的几条路

**多进程**：`multiprocessing`、`ProcessPoolExecutor`。代价是进程创建开销、进程间通信需要序列化（pickle），大对象传递很贵。Linux 上可以用 `fork` 共享内存，但 macOS 默认改用 `spawn`，跨平台代码要显式处理。

```python
from concurrent.futures import ProcessPoolExecutor

def work(n):
    return sum(i * i for i in range(n))

if __name__ == '__main__':     # 必须加这个守卫，否则 spawn 下会无限创建进程
    with ProcessPoolExecutor() as pool:
        results = list(pool.map(work, [2_000_000] * 4))
```

**C 扩展 / Cython / NumPy**：把计算密集部分放进 C，并在不访问 Python 对象时用 `Py_BEGIN_ALLOW_THREADS` 释放 GIL。这是 NumPy 能并行计算的真正原因。

**asyncio**：单线程事件循环，把等待变成回调，适合海量并发 I/O，但它**不能**加速 CPU 计算。

**子解释器（PEP 684）**：Python 3.12 起允许为子解释器创建独立的 GIL，多个解释器可真正并行。不过 C 扩展的兼容性是限制，生态支持仍在推进。

**自由线程（PEP 703）**：3.13 提供 `--disable-gil` 的实验性构建，无 GIL 模式下单线程性能有损失，生态兼容也需要时间。它目前不是默认选项，生产环境要谨慎。

## 多进程的实际代价

多进程能绕开 GIL，但不是免费的，几个必须提前知道的成本：

**启动方式决定行为。** Linux 默认 `fork`，子进程直接继承父进程内存，启动快；macOS 从 Python 3.8 起默认 `spawn`，Windows 一直是 `spawn`，会重新导入主模块。所以跨平台代码必须把入口写在 `if __name__ == '__main__':` 里，否则会递归创建进程。

**进程间通信要序列化。** `ProcessPoolExecutor` 的参数和返回值都走 pickle，一个 100MB 的数组来回传，序列化时间可能超过计算时间。解决思路是把数据放在共享内存里，只传句柄：

```python
from multiprocessing import shared_memory
import numpy as np

shm = shared_memory.SharedMemory(create=True, size=8 * 1024 * 1024)
arr = np.ndarray((1024, 1024), dtype=np.float64, buffer=shm.buf)
# 子进程用名字重新 attach 到同一块内存
```

**进程池的进程数不是越多越好。** 默认等于 CPU 核数，但每个进程都有解释器启动和内存开销（一个进程几十 MB 起步），机器内存不够时反而会频繁换页。

**异常和日志要单独处理。** 子进程里的异常会以 `pickle` 形式传回父进程，堆栈信息可能不完整；日志输出到各自的 stdout，需要统一收集，否则会交错混乱。

一个实用的决策顺序：能改成 asyncio 就用 asyncio（无进程开销），必须阻塞 I/O 用线程池，纯 Python 计算才上进程池，而计算量真的大到一定程度，应该考虑 NumPy/Cython/Rust 扩展这类「把循环挪到 C 里」的方案。

## 怎么选并发方案

| 任务类型 | 推荐方案 |
|---|---|
| 大量网络请求、爬虫、API 聚合 | `asyncio` 或线程池 |
| 文件读写、数据库调用（阻塞库） | 线程池（`ThreadPoolExecutor`） |
| CPU 密集计算（纯 Python） | 多进程，或改用 C 扩展 / NumPy |
| 混合负载 | 进程池做计算 + 进程内 asyncio 做 I/O |

判断标准很简单：**任务是「等」为主还是「算」为主**。等为主用线程/协程，算为主用进程或换语言级方案。

## 常见误解

- **「加了线程就能加速」**：CPU 密集任务不会，甚至更慢。
- **「GIL 保证了线程安全」**：只保证单条字节码级别的解释器内部安全，业务逻辑仍需自己加锁。
- **「GIL 让 Python 不能多线程」**：I/O 场景多线程完全有效。
- **「GIL 是 Python 的缺陷」**：它是为单线程性能与 C 扩展兼容性做的取舍，移除的代价很高。

## 参考资料

- Python 官方文档：threading、`sys.setswitchinterval`、`multiprocessing`
- Python 官方 Wiki：GlobalInterpreterLock
- PEP 703：Making the Global Interpreter Lock Optional in CPython
- David Beazley：Understanding the Python GIL（PyCon 2010）
