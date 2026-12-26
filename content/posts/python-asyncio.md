---
title: Python asyncio 与协程：单线程事件循环的完整链路
slug: python-asyncio
date: 2026-10-19
description: 从事件循环与协程的原语讲起，说清 await 的挂起恢复机制、Task 与取消语义、asyncio.gather 的取舍，以及阻塞调用这个头号坑。
category: 编程语言
tags: [Python, asyncio, 协程]
---

写下 async def 拿到一个协程对象，直接调用它，里面的代码一行也不会跑——单线程里的并发全由那个循环在背后排班。它守着一份就绪回调、一组定时器和一个 I/O 通知机制，不停地把可以继续的部分推下去，再把等到的结果接回来。文章讲清挂起与恢复到底怎么发生、Task 与 Future 的层级关系、取消为什么只能在下一个挂起点生效，也对比了新老两种并发等待方式的取舍，并指出在协程里塞进阻塞调用这个最伤人的失误。

## 事件循环是最小内核

asyncio 的核心只有一个东西：**事件循环（event loop）**。它维护一个就绪队列和一个基于 `selectors` 的 I/O 多路复用器，不断重复：

1. 取出所有已就绪的回调执行；
2. 计算最近的定时器到期时间，用这个时间作为超时调用 `selector.select(timeout)`；
3. 把就绪的 I/O 事件对应的回调重新入队；
4. 重复。

所有「并发」都发生在这个单线程循环里。`async def` 定义的是**协程函数**，调用它得到协程对象，必须交给循环（`await` 或 `create_task`）才会执行。

| 概念 | 是什么 | 谁负责调度 |
|---|---|---|
| coroutine | `async def` 产生的对象 | 被 `await` 或被包装成 Task |
| Task | 把协程注册进循环的包装，含状态与结果 | 事件循环 |
| Future | 更底层的「将来会有结果」的占位 | 事件循环 |
| `await` | 挂起当前协程，把控制权交回循环 | 被挂起的协程自己 |
| `asyncio.gather` | 并发等待多个 awaitable | 循环 + 内部 Task 列表 |

`Task` 是 `Future` 的子类，`await` 一个 `Task` 就是等它完成。这个关系解释了为什么「创建了协程但没 await 也没 create_task」的代码一行都不会执行——协程对象根本没被注册进循环。

> 一个必须建立的直觉：`await` 不是「阻塞等待」，而是「我先让出，等我的东西好了再叫我」。所以 `await` 只能出现在协程里，也不能用来等一个同步的耗时操作。

## 一个最小可运行示例

```python
import asyncio
import time


async def fetch(name: str, delay: float) -> str:
    print(f"[{time.strftime('%X')}] start {name}")
    await asyncio.sleep(delay)          # 挂起点：让出控制权，不阻塞线程
    print(f"[{time.strftime('%X')}] done  {name}")
    return f"{name}-ok"


async def main() -> None:
    # 并发执行：两个 sleep 并行，总耗时约 1 秒而不是 2 秒
    t0 = time.perf_counter()
    results = await asyncio.gather(
        fetch("a", 1.0),
        fetch("b", 1.0),
    )
    print(results, round(time.perf_counter() - t0, 2))

    # 串行执行：总耗时约 2 秒
    t0 = time.perf_counter()
    await fetch("c", 1.0)
    await fetch("d", 1.0)
    print("serial", round(time.perf_counter() - t0, 2))


asyncio.run(main())          # Python 3.7+，创建循环、运行、收尾
```

Python 3.11 起有 `asyncio.TaskGroup`，用于替代裸 `gather` 做结构化并发：

```python
async def main() -> None:
    async with asyncio.TaskGroup() as tg:
        t1 = tg.create_task(fetch("x", 1.0))
        t2 = tg.create_task(fetch("y", 1.0))
    # 退出 with 时等待全部完成；任一任务抛异常会取消其余任务并抛出 ExceptionGroup
    print(t1.result(), t2.result())
```

这是版本差异里最值得注意的一处：`gather` 默认在第一个任务抛异常时**不会**取消其他任务，容易留下「孤儿任务」；`TaskGroup` 的语义是「要么全成，要么全取消」，更接近工程预期。Python 3.11 之前需要用 `asyncio.wait` 加手动取消来模拟。

## 取消语义与超时

取消是 asyncio 里最容易写错的部分。`task.cancel()` 不会立刻杀死任务，它只是往任务里注入一个 `CancelledError`，在下一个 `await` 处抛出。所以：

- 任务必须在 `await` 点才能响应取消；
- 如果任务在 `try/except` 里吞掉了 `CancelledError`，取消会失效；
- 清理逻辑应放在 `try/finally` 里，并且不要重新抛出被吞掉的取消异常。

```python
import asyncio


async def worker() -> None:
    try:
        await asyncio.sleep(10)
    except asyncio.CancelledError:
        print("被取消，做清理")
        raise                    # 必须重新抛出，否则取消被吞
    finally:
        print("finally 一定执行")


async def main() -> None:
    task = asyncio.create_task(worker())
    await asyncio.sleep(0.1)
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        print("确认已取消")


asyncio.run(main())
```

超时控制在 3.11 之后推荐用 `asyncio.timeout()`（上下文管理器），更早的版本用 `asyncio.wait_for()`。两者都会在超时时取消内部任务，但 `wait_for` 有个历史坑：它可能吞掉内部任务抛出的异常，3.11 修复了这一点。

## 协程与生成器的关系

asyncio 的协程在实现上是生成器的近亲：`await` 的底层是 `yield`，`__await__` 返回一个迭代器，事件循环通过 `send()` 驱动它前进。这也是为什么早期 asyncio 用 `@asyncio.coroutine` 加 `yield from` 写协程——语法糖换掉之后，机制没变。

理解这层关系有助于解释两个现象：一是「协程函数调用后返回的是协程对象，而不是结果」，因为函数体还没开始执行；二是「协程不能跨线程随意调度」，因为它的执行状态保存在栈帧里，只能由持有它的循环驱动。相对地，`async` 生成器（`async def` 里用 `yield`）可以在协程内部产出多个值，异步迭代用 `async for` 消费。

## 常见坑

**在协程里调用阻塞函数。** 这是头号问题。`time.sleep`、`requests.get`、`open().read()`、CPU 密集循环都会卡住整个事件循环，所有任务一起停摆。正确做法是：换异步库（`aiohttp`、`httpx.AsyncClient`、`asyncpg`），或者用 `asyncio.to_thread()`（3.9+）/ `loop.run_in_executor()` 把阻塞调用扔到线程池。

```python
import asyncio, requests


def blocking_fetch(url: str) -> int:
    return requests.get(url, timeout=5).status_code     # 同步阻塞


async def main() -> None:
    # 错误：直接调用会阻塞事件循环
    # blocking_fetch("https://example.com")

    # 正确：扔到默认线程池执行，不阻塞循环
    code = await asyncio.to_thread(blocking_fetch, "https://example.com")
    print(code)


asyncio.run(main())
```

**忘记 `await` 导致协程被丢弃。** `asyncio.create_task(coro())` 之后如果任务引用丢失、又没有强引用持有，任务可能在完成前被垃圾回收，出现「代码没跑完也没有报错」。规范做法是把 task 存进集合，或使用 `TaskGroup`。

**在已经运行的循环里调用 `asyncio.run`。** Jupyter、FastAPI 的请求处理函数里循环已在运行，`asyncio.run` 会抛 `RuntimeError: asyncio.run() cannot be called from a running event loop`。此时应直接 `await`，或者用 `nest_asyncio`（不推荐用于生产）。

**`asyncio.create_task` 里没处理异常。** 任务抛出的异常不会自动传播到创建者，只会在 `await task` 时抛出；不 await 的话，异常在任务被回收时打印成「Task exception was never retrieved」警告，很容易被日志淹没。用 `TaskGroup` 或给任务加 `done_callback` 检查。

**把 asyncio 当多线程用。** asyncio 是单线程并发，只对 I/O 等待有效。CPU 密集任务要么用 `ProcessPoolExecutor`，要么换语言级方案（NumPy、C 扩展），否则只是把阻塞换了个地方。

**混用 `async` 与同步 API 的库。** 比如在异步上下文里调用 SQLAlchemy 的同步 ORM、调用同步的 Redis 客户端。这类阻塞往往发生在深层调用里，profile 时才暴露，选型时就要确认库是否提供原生异步实现。

## 版本演进要点

| 版本 | 变化 | 影响 |
|---|---|---|
| 3.5 | `async`/`await` 语法、`@asyncio.coroutine` 废弃 | 协程成为语言特性 |
| 3.7 | `asyncio.run()`、`create_task`、`asyncio.get_running_loop()` | 入口统一 |
| 3.8 | `asyncio.to_thread` 尚需自己写，`get_event_loop` 语义收紧 | 循环获取变严格 |
| 3.9 | `asyncio.to_thread()` | 阻塞调用卸载变简单 |
| 3.11 | `TaskGroup`、`asyncio.timeout()`、`ExceptionGroup` | 结构化并发成为可能 |
| 3.12 | 每个任务独立的上下文变量、更好的自省 | 调试体验提升 |

## 工程上的判断标准

| 场景 | 建议 |
|---|---|
| 上千并发网络请求、WebSocket、长连接 | asyncio，收益最明显 |
| 少量并发、以计算为主 | 同步代码或 `concurrent.futures`，别硬上 asyncio |
| 混合阻塞库与异步 | `asyncio.to_thread` 兜底，但要监控线程池饱和 |
| CPU 密集 | `ProcessPoolExecutor`，或换用 C 扩展 / NumPy |

asyncio 的收益随并发量增长，但成本是「整条调用链都必须异步」。一旦某个环节只能用同步库，就得靠 `to_thread` 打补丁，而线程池默认只有 `min(32, cpu+4)` 个线程，高并发下会变成新的瓶颈。

> 选型时问一句：这个服务里有没有一个无法替换的同步阻塞依赖？如果有，asyncio 的收益会被显著削弱，线程池模型可能更诚实。

## 参考资料

- Python 官方文档：`asyncio` — Asynchronous I/O（含 Coroutines and Tasks、Event Loop、Task Groups）
- PEP 492：Coroutines with async and await syntax
- PEP 3156：Asynchronous IO Support Rebooted（asyncio 设计文档）
- Python 3.11 发布说明：`asyncio.TaskGroup`、`asyncio.timeout()`、ExceptionGroup
