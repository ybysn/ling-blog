---
title: Go 调度器 GMP 模型：为什么 goroutine 能开到百万
slug: go-scheduler-gmp
date: 2026-10-21
description: 拆解 G、M、P 三个角色与工作窃取、抢占式调度、系统调用交接，说明 goroutine 轻量的原因和调度器相关的常见性能陷阱。
category: 编程语言
tags: [Go, 调度器, 并发]
seeAlso: [go-concurrency, go-memory-allocator, python-gil, jvm-memory-and-gc]
aliases: [GMP, Goroutine 调度]
---

百万个 goroutine 同时活着，机器并不会真的开出一百万个线程——Go 运行时只按需创建 M，真正决定并行度的是 P 的数量。每个 P 守着自己的本地队列，队列空了就去全局队列取，或者到别人的队列里偷一半。这篇拆解 G、M、P 三个角色，讲调度循环、协作与异步抢占的差别、系统调用时的交接，以及由此衍生的性能陷阱。

## 三个角色

Go 运行时自己实现了一套用户态调度器，核心是三个结构：

| 角色 | 全称 | 是什么 | 数量 |
|---|---|---|---|
| G | Goroutine | 协程，含栈、程序计数器、状态 | 任意多个，可达百万 |
| M | Machine | 操作系统线程 | 默认上限 10000（`runtime/debug.SetMaxThreads`） |
| P | Processor | 调度上下文，持有本地可运行队列 | 默认等于 `GOMAXPROCS`，即 CPU 核数 |

关键点是 **P 的数量决定了并行度**，M 只是执行载体。一个 M 必须绑定一个 P 才能执行 G；如果 M 因为系统调用阻塞，P 会被交出去给其他 M。所以「开了 1000 个 goroutine」不等于「开了 1000 个线程」——运行时只在有可运行 G 且 P 未被满足时才创建新 M。

G 之所以轻，是因为它的栈是**分段栈**：初始只有 2KB（早期 8KB，Go 1.4 起降到 2KB），按需增长，最大默认 1GB（`debug.SetMaxStack`）。对比线程栈通常是 1MB 起，这就是百万 goroutine 可行的直接原因。

> goroutine 的成本低到可以「为每个请求开一个 goroutine」，但低成本不等于零成本：一个 goroutine 至少占 2KB 栈加一个 `g` 结构体，百万级就是 GB 级内存。判断标准是「这个并发单元是否长期存活」。

## 调度循环与工作窃取

每个 P 有一个本地运行队列（`runq`，256 个槽位的环形数组），还有一个全局队列 `runq`。调度循环的逻辑大致是：

1. 从本地队列取 G 执行；
2. 本地队列空了，去全局队列取一批（一次搬 1/4 到本地）；
3. 全局也空了，去其他 P 的本地队列**偷一半**（work stealing）；
4. 还是没活干，检查 netpoller 是否有就绪的 G；
5. 都没有，M 进入休眠，P 被放回空闲列表。

工作窃取是这套设计的关键。它避免了「一个 P 忙死、其他 P 闲着」的负载不均，而窃取一半（而不是一个）让负载均衡的代价被摊薄。同时本地队列让绝大多数调度决策不需要加锁。

```go
package main

import (
	"fmt"
	"runtime"
	"sync"
	"time"
)

func main() {
	// GOMAXPROCS 决定 P 的数量，即真正的并行度
	fmt.Println("GOMAXPROCS =", runtime.GOMAXPROCS(0))
	fmt.Println("CPU =", runtime.NumCPU())

	var wg sync.WaitGroup
	// 10 万个 goroutine，初始栈各 2KB，总量可控
	for i := 0; i < 100_000; i++ {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			time.Sleep(time.Millisecond) // 让调度器有切换点
		}(i)
	}
	wg.Wait()

	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	fmt.Printf("goroutines=%d heap=%.1fMB\n",
		runtime.NumGoroutine(), float64(m.HeapAlloc)/1024/1024)
}
```

## 抢占：协作与异步抢占

Go 1.14 之前是**协作式抢占**：编译器在函数调用的序言里插入检查，看 `g.stackguard0` 是否被设成特殊值，如果是就让出。这带来一个著名问题：一个没有函数调用的大循环（比如纯计算循环）永远不会被抢占，会饿死同一 P 上的其他 goroutine，GC 的 STW 也会因此被拖长。

Go 1.14 引入**基于信号的异步抢占**（`SIGURG`）：sysmon 线程发现某个 G 运行超过 10ms 就发信号，信号处理器把该 G 标记为需要抢占，返回用户态时执行调度。这让「死循环饿死调度器」的问题基本消失。

不过仍有边界：`cgo` 调用、`syscall` 内部的代码、以及带 `//go:nosplit` 的函数不能被异步抢占。理解这一点有助于解释为什么 CGO 密集的程序调度表现会变差。

## 系统调用与 netpoller

阻塞型系统调用是调度器最需要处理的场景，Go 分两类处理：

| 场景 | 运行时行为 | 后果 |
|---|---|---|
| 阻塞式 syscall（文件读写、部分 CGO） | M 与 P 解绑，P 交给其他 M；G 继续占用原 M | 线程数可能暴涨，靠 `SetMaxThreads` 兜底 |
| 网络 I/O | 交给 netpoller，G 变 `_Gwaiting`，P 立即释放 | 不占线程，10 万连接只需少量线程 |
| channel 阻塞 / mutex 阻塞 | G 挂到等待队列，P 释放 | 完全用户态，成本极低 |
| `time.Sleep` | G 交给定时器堆 | 不占线程 |

这就是「Go 的网络程序能轻松撑住几十万连接」的原因：网络 I/O 走 epoll/kqueue 的 netpoller，线程数只跟 CPU 核数相关，而 goroutine 的挂起只是内存里的状态变化。

> 一个常被忽略的推论：把网络服务写成「每个请求一个 goroutine」的阻塞风格是可行的，但把文件读写写成这样不可行——文件 I/O 在 Linux 上无法用 epoll 有效多路复用，Go 只能用阻塞 syscall 加线程池兜底，线程数会随并发量上涨。

## G 的状态机

调度器维护每个 G 的状态，用 `go tool trace` 看到的着色条就是这些状态的耗时分布。主要状态有：

- `_Grunnable`：在队列里等着被调度；
- `_Grunning`：正在某个 M 上执行；
- `_Gwaiting`：阻塞在 channel、锁、netpoller、定时器上；
- `_Gsyscall`：在执行系统调用；
- `_Gdead`：已结束，等待被复用。

G 结束后不会立刻释放，而是放进 P 的 `gFree` 列表里复用，这样高频创建 goroutine 不必每次都分配栈和结构体。这也解释了为什么 `runtime.NumGoroutine()` 在大量短生命周期 goroutine 场景下增长得没有想象中快。

## 常见坑

**以为 `GOMAXPROCS` 越大越快。** 它只是并行执行的 P 数量，超过核数只会增加切换。容器里 `GOMAXPROCS` 默认读宿主机核数，在 CPU limit 受限的容器中应使用 `automaxprocs` 或 Go 1.25 的容器感知默认值（`GOMAXPROCS` 自动适配 cgroup 配额）。

**`time.After` 在循环里泄漏。** `for { select { case <-time.After(time.Second): } }` 每次都会新建一个定时器，在到期前不会被回收。循环里应复用 `time.NewTicker`，并在退出时 `Stop()`。

**无缓冲 channel 加单 goroutine 导致死锁。** 发送方阻塞等接收方，而接收方就是发送方自己——`fatal error: all goroutines are asleep - deadlock!`。这类报错出现时先看有没有「同一个 goroutine 既发又收」。

**goroutine 泄漏。** 最常见的形态是「发送方往 channel 发，但没有接收方了」，或「`select` 里没有 `ctx.Done()` 分支」。生产代码里给 goroutine 传 `context.Context`，并在 `select` 里监听 `ctx.Done()`，是防止泄漏的标准做法。

**在 goroutine 里直接 panic。** 未捕获的 panic 会终止整个进程，不会只影响那个 goroutine。需要在 goroutine 内部 `defer recover()`，并把错误通过 channel 或 `errgroup` 传回调用方。

**用 `sync.WaitGroup` 的 `Add` 在 goroutine 内调用。** `Add` 必须在 `go` 语句之前完成，否则 `Wait` 可能提前返回。这是竞态，`go test -race` 能查出来。

**`runtime.Gosched()` 当让出手段。** 它只是把当前 G 放回队列，不能保证其他 G 一定运行，也不能替代锁。用它来「修」并发 bug 是治标不治本。

## 与其他并发模型的对比

| 模型 | 调度单位成本 | 并行度 | 编程模型 | 代表 |
|---|---|---|---|---|
| OS 线程 | 1MB 栈起，切换需内核态 | 受线程数限制 | 抢占式，共享内存 + 锁 | Java、C++ |
| 协程（用户态） | 2KB 起，切换在用户态 | 由 GOMAXPROCS 决定 | 阻塞风格，channel 通信 | Go |
| 事件循环 + Future | 回调/Promise 对象 | 单线程（或多进程） | 非阻塞，显式 await | JavaScript、Python asyncio |

Go 的取舍是「让并发代码写起来像同步代码」，代价是运行时更复杂、GC 需要配合（写屏障、栈扫描）、以及调度器本身成为性能分析的对象（`go tool trace`、`GODEBUG=schedtrace=1000`）。

> 排查调度问题时的顺序：先看 `GOMAXPROCS` 与实际 CPU 配额是否匹配，再看是否有阻塞 syscall 或 CGO，最后才用 `go tool trace` 看 goroutine 的等待分布。绝大多数「goroutine 慢」的问题根因在前两者。

## 参考资料

- Go 官方文档：The Go Programming Language Specification（goroutines、channel）、`runtime` 包文档
- Go 官方博客：Go Scheduler（`runtime` 设计文档 `design/26858`）
- Dmitry Vyukov：Scalable Go Scheduler Design Doc
- Go 官方文档：A Guide to the Go Garbage Collector、`go tool trace` 使用说明
