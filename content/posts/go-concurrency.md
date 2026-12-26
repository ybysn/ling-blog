---
title: Go 并发模型：Goroutine、Channel 与调度器
slug: go-concurrency
date: 2026-10-30
description: goroutine 为什么便宜、G-M-P 调度器如何做工作窃取、channel 的同步语义与 select 的用法，以及 context 取消和并发安全的常见坑。
category: 编程语言
tags: [Go, 并发, 调度]
---

同一个循环开十万个 goroutine 毫无压力，换成十万个操作系统线程机器立刻打满——差别不在语法，而在栈的大小、切换的路径和由谁来做调度。Go 把这套机制收进运行时自己实现：G、M、P 三个角色分工，本地队列空了就去别的 P 那里偷活。这篇从 goroutine 的成本讲起，讲到 channel 的同步语义、select 与 context，也把并发安全与调试观测的常见坑列了出来。

## Goroutine 为什么便宜

goroutine 是用户态调度的轻量执行单元，初始栈只有 **2KB**（Go 1.4 起），按需扩缩，栈的复制与搬移由运行时处理。相比之下，操作系统线程的栈通常预分配 1–8MB。

| 对比项 | 线程 | goroutine |
|---|---|---|
| 初始栈 | 1–8MB | 2KB，可增长 |
| 切换成本 | 内核态切换，微秒级 | 用户态切换，百纳秒级 |
| 调度者 | 操作系统 | Go 运行时 |
| 数量级 | 数千 | 数十万 |
| 通信方式 | 共享内存 + 锁 | channel（也支持锁） |

```go
func main() {
    var wg sync.WaitGroup
    for i := 0; i < 100000; i++ {
        wg.Add(1)
        go func(n int) {
            defer wg.Done()
            _ = n * n
        }(i)
    }
    wg.Wait()
}
```

十万个 goroutine 在这个例子里完全可行，换成十万个线程则会直接把机器打满。

## G-M-P 调度模型

- **G**：goroutine，包含栈、指令位置、上下文；
- **M**：machine，操作系统线程，真正执行代码的载体；
- **P**：processor，逻辑处理器，持有本地运行队列，数量由 `GOMAXPROCS` 决定（默认等于 CPU 核数）。

关键点：**M 必须绑定一个 P 才能执行 G**。P 的数量决定了真正的并行度，所以 `GOMAXPROCS=1` 时即使开再多 goroutine 也没有 CPU 层面的并行。

调度流程：

1. 新 goroutine 优先放入当前 P 的**本地队列**（容量 256）；
2. 本地队列满了，把一半转移到**全局队列**；
3. P 本地队列空了，先从全局队列取一批，再去**其他 P 的本地队列偷一半**（work stealing）；
4. 如果都没活干，M 进入休眠；此时运行时可能让它去轮询网络（netpoller），避免 I/O 阻塞浪费线程。

当 goroutine 执行**阻塞的系统调用**时，运行时会解绑 M 和 P，把 P 交给另一个 M 继续跑其他 goroutine；系统调用返回后，原 M 尝试抢回 P，抢不到就把 G 放回全局队列自己休眠。这就是为什么阻塞调用不会像线程模型那样直接拖垮调度。

**协作式抢占**：Go 1.14 之前只在函数调用的检查点检查抢占标志，长循环会霸占 P；1.14 起引入基于信号的**异步抢占**，循环也能被打断。

## Channel 的同步语义

channel 是带类型的通信管道，`make(chan T, n)` 中 `n` 是缓冲大小：

| 类型 | 发送行为 | 接收行为 |
|---|---|---|
| 无缓冲 `chan T` | 阻塞直到有接收方 | 阻塞直到有发送方 |
| 有缓冲 `chan T, n` | 缓冲未满时立即返回，满了阻塞 | 缓冲非空时立即返回，空了阻塞 |
| 已关闭 | **panic** | 先取出剩余元素，再返回零值且 `ok=false` |

```go
ch := make(chan int, 2)
ch <- 1
ch <- 2
// ch <- 3        // 死锁：缓冲已满且无接收方

close(ch)
v, ok := <-ch     // v=1, ok=true
v, ok = <-ch      // v=2, ok=true
v, ok = <-ch      // v=0, ok=false（已关闭且取空）
```

规则要记牢：

- **只有发送方能关闭 channel**，关闭已关闭的 channel 会 panic；
- 关闭后继续发送会 panic；
- 接收方不要关闭 channel，否则多个发送方容易重复关闭；
- `nil` channel 的收发永远阻塞，可以用它来「禁用」某个分支。

无缓冲 channel 的收发是一次**同步握手**，两个 goroutine 在此交汇，所以它天然可以做同步原语：

```go
done := make(chan struct{})
go func() {
    doWork()
    close(done)       // 关闭表示完成，比 <-struct{}{} 更惯用
}()
<-done
```

用 `chan struct{}` 而不是 `chan bool`，因为空结构体不占内存，语义上也只表示「一个事件」。

## select：多路复用

`select` 同时等待多个 channel 操作，随机选一个就绪的执行（随机是为了避免饥饿）：

```go
select {
case v := <-ch1:
    handle(v)
case ch2 <- msg:
    // 发送成功
case <-time.After(2 * time.Second):
    return errors.New("timeout")
default:
    // 没有任何 case 就绪时立刻执行，用于非阻塞尝试
}
```

几个坑：

- **`time.After` 会泄漏定时器**（Go 1.23 之前），在循环里用 `time.After` 会不断创建定时器直到触发。循环中用 `time.NewTimer` 并 `Stop()`，或 Go 1.23+ 直接用 `time.After`（已优化）。
- **空 select `select {}` 会永久阻塞**，主 goroutine 这样写会触发 `all goroutines are asleep - deadlock!`。
- 带 `default` 的 select 不是「等待」，而是「尝试」，在循环里空转会把 CPU 打满。

## context：取消与超时

`context` 用来在调用链上传递取消信号、超时和请求范围的值：

```go
func fetch(ctx context.Context, url string) error {
    ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
    defer cancel()     // 必须调用，否则泄漏

    req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
    if err != nil {
        return err
    }
    resp, err := http.DefaultClient.Do(req)
    if err != nil {
        return err          // ctx 超时后返回 context.DeadlineExceeded
    }
    defer resp.Body.Close()
    return nil
}
```

规范：

- `context.Context` 作为**第一个参数**传递，不要放进 struct；
- `cancel` 一定要 `defer` 调用；
- 不要把业务数据塞进 context，只放请求级元数据（trace id、认证信息）。

## 并发安全

**共享可变状态 + 多 goroutine 访问 = 数据竞争**。检测手段是 race detector：

```bash
go test -race ./...
go run -race main.go
```

它能在运行时捕获未同步的读写并打印两处调用栈，代价是内存和 CPU 开销上升，所以只在测试和排查时开。

常见同步工具：

| 工具 | 适用 |
|---|---|
| `sync.Mutex` / `RWMutex` | 保护临界区，读多写少用 RWMutex |
| `sync.WaitGroup` | 等待一组 goroutine 结束 |
| `sync.Once` | 只执行一次的初始化 |
| `sync/atomic` | 计数器、标志位等简单原子操作 |
| `channel` | goroutine 之间传数据、移交所有权 |

`sync.Mutex` 记得用指针接收者，值拷贝会把锁复制一份，等于没锁：

```go
type Counter struct {
    mu sync.Mutex     // 不要拷贝
    n  int
}

func (c *Counter) Inc() {   // 指针接收者
    c.mu.Lock()
    defer c.mu.Unlock()
    c.n++
}
```

## 惯用模式

**worker pool：固定数量的 worker 消费任务队列。**

```go
func workerPool(tasks <-chan Task, results chan<- Result, workers int) {
    var wg sync.WaitGroup
    for i := 0; i < workers; i++ {
        wg.Add(1)
        go func() {
            defer wg.Done()
            for t := range tasks {       // channel 关闭后自动退出循环
                results <- process(t)
            }
        }()
    }
    wg.Wait()
    close(results)
}
```

这里的关键是**由发送方关闭 `tasks`**，worker 用 `for range` 读到关闭自动退出。这是 channel 最惯用的用法。

**扇出与汇聚（fan-out / fan-in）**：多个 goroutine 并行处理同一批任务，再把结果汇聚到一个 channel。注意汇聚时需要一个独立的 goroutine 在所有生产者结束后关闭结果 channel，否则主协程的 `range` 会一直阻塞。

**errgroup：带错误传播和取消的并发组。**

```go
import "golang.org/x/sync/errgroup"

func fetchAll(ctx context.Context, urls []string) ([]string, error) {
    g, ctx := errgroup.WithContext(ctx)
    g.SetLimit(8)                        // 限制并发数
    results := make([]string, len(urls))

    for i, u := range urls {
        i, u := i, u                      // Go 1.22 前必须这样捕获循环变量
        g.Go(func() error {
            body, err := fetch(ctx, u)
            if err != nil {
                return err                // 任意一个失败会取消整个组
            }
            results[i] = body             // 不同下标写入，无竞争
            return nil
        })
    }
    if err := g.Wait(); err != nil {
        return nil, err
    }
    return results, nil
}
```

Go 1.22 起，`for` 循环变量改为每次迭代新建绑定，所以 `i, u := i, u` 这种写法可以省略。在 1.21 及更早版本，不捕获就会出现所有 goroutine 都用最后一个值的问题——这和 JavaScript 的 `var` 闭包坑是同一类错误。

**单向 channel 约束接口。** 函数参数写成 `chan<- T`（只发）或 `<-chan T`（只收），让编译器帮你检查方向，比在注释里写「这个 channel 只能读」可靠得多。

## 并发调试与观测

**`GOTRACEBACK` 与 goroutine dump。** 程序卡住时，给进程发 `SIGQUIT` 会打印所有 goroutine 的栈，是排查死锁最直接的手段：

```bash
kill -QUIT <pid>
# 或者代码里用 pprof 主动导出
go tool pprof http://localhost:6060/debug/pprof/goroutine
```

**死锁的典型形态。** 所有 goroutine 都在等 channel，且没有发送方，运行时会打印 `fatal error: all goroutines are asleep - deadlock!`。注意这个检测只在**所有** goroutine 都阻塞时触发，如果还有一个 goroutine 在跑（比如 HTTP 服务器的主循环），死锁就不会被检测到，只会表现为请求永远不返回。

**goroutine 泄漏。** 最常见的两种：

```go
// 泄漏一：无缓冲 channel 没有接收方，发送永久阻塞
ch := make(chan int)
go func() { ch <- 42 }()      // 这个 goroutine 永远退出不了

// 泄漏二：接收方只取一个值就返回，剩下的发送方卡住
ch2 := make(chan int)
go func() {
    for i := 0; i < 3; i++ { ch2 <- i }   // 第 2 次发送时无人接收
}()
fmt.Println(<-ch2)            // 只读一个
```

第二种在 `select` + `ctx.Done()` 的场景里最常见。规范做法是：**谁创建 goroutine，谁负责确保它有退出路径**，并且每个阻塞操作都要能响应 context 取消。

```go
select {
case result := <-ch:
    return result
case <-ctx.Done():
    return ctx.Err()      // 调用方超时，不再等待
}
```

**`runtime.NumGoroutine()` 做基线监控。** 服务里可以定期打印这个数字，如果持续增长且不回落，基本可以确定有泄漏。生产环境更规范的做法是接 pprof 或 metrics。

## 实践建议

- **先想清楚所有权**：数据由谁产生、谁消费，尽量用 channel 传递，避免共享。
- **不要用 channel 做锁**，`sync.Mutex` 更清晰。
- **goroutine 必须有退出路径**，否则泄漏。用 context 或 done channel 控制生命周期。
- **限制并发数**，用带缓冲的 channel 当信号量，或者 `golang.org/x/sync/semaphore`。
- **别迷信「channel 一定更好」**：Go 官方文档明确说，简单场景下 Mutex 往往更简单直接。

```go
// 用缓冲 channel 限制并发数
sem := make(chan struct{}, 10)
for _, task := range tasks {
    sem <- struct{}{}          // 满 10 个就阻塞
    go func(t Task) {
        defer func() { <-sem }()
        process(t)
    }(task)
}
```

## 参考资料

- Go 官方文档：Effective Go（Concurrency）、The Go Memory Model
- Go 官方博客：Go's work-stealing scheduler、Scheduling In Go（Part I/II/III）
- Go 官方文档：`sync`、`context`、`time` 包说明
- 《Go 语言圣经》（The Go Programming Language）第 8、9 章
