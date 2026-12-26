---
title: C# async/await 与状态机：编译器替你写了什么
slug: csharp-async-await
date: 2026-10-16
description: 从 Task 与 AsyncMethodBuilder 讲起，拆解编译器生成的状态机、同步上下文对续体的影响，以及 async void 与死锁这类经典陷阱。
category: 编程语言
tags: [C#, async, 编译器]
---

写下 await 的那一刻，编译器并没有变出线程，它只是把方法切碎、装进一个能被反复唤醒的状态机里。理解了这层改写，UI 线程上为什么偶发卡死、async void 为什么能把进程带走、同步等待为什么会僵住，就不再是需要背的教条。文章从 Task 与线程的区别入手，走到上下文捕获、取消透传，再拿前端那套 Promise 机制做一张对照表。

## Task 不是线程

C# 的 `async/await` 建立在 `Task` 之上，而 `Task` 表示的是「一个将来会有结果的异步操作」，不是「一个线程」。`await` 一个 `Task` 不等于新建线程，也不等于阻塞当前线程——它把方法的剩余部分注册为续体（continuation），当前线程返回去做别的事。

这一点和 JavaScript 的 Promise 更接近，而与 Java 的 `Future.get()` 完全不同。C# 中真正的「发起 I/O」发生在 `await` 之前的那个调用里，比如 `HttpClient.GetStringAsync` 会立刻发起请求并返回一个未完成的 `Task`。

| 概念 | 含义 | 与线程的关系 |
|---|---|---|
| `Task` | 异步操作的结果占位 | 无，可能在线程池、也可能在 I/O 完成回调 |
| `Task<T>` | 带结果的 `Task` | 同上 |
| `ValueTask<T>` | 结构体版本，减少分配 | 同上，但只能 await 一次 |
| `await` | 挂起方法，注册续体 | 不阻塞线程 |
| `SynchronizationContext` | 决定续体在哪执行 | 影响后续代码跑在哪个线程 |

> 理解 `await` 的关键是「状态机 + 续体」：方法被编译器切成若干段，`await` 是切点；如果 `Task` 已完成，编译器直接同步继续，不做任何调度——这就是「已完成的任务没有异步开销」。

## 编译器生成的状态机

一个 `async` 方法会被编译器改写成「一个实现了 `IAsyncStateMachine` 的结构体 + 一个 `AsyncTaskMethodBuilder`」。状态机的 `MoveNext` 方法包含所有逻辑，`state` 字段记录执行到哪一步。

```csharp
using System;
using System.Net.Http;
using System.Threading.Tasks;

class Demo
{
    static readonly HttpClient Http = new();

    // 你写的代码
    static async Task<int> FetchLengthAsync(string url)
    {
        var text = await Http.GetStringAsync(url);
        return text.Length;
    }

    // 编译器大致生成的结构（示意，非真实 IL）
    // struct <FetchLengthAsync>d__1 : IAsyncStateMachine
    // {
    //     public int state;              // -1 开始，0 在第一个 await 处挂起
    //     public AsyncTaskMethodBuilder<int> builder;
    //     public string url;             // 参数提升为字段，跨 await 存活
    //     public string text;            // 局部变量同样提升为字段
    //     void MoveNext() { ... }        // 全部逻辑都在这里
    //     void SetStateMachine(...) { }
    // }

    static async Task Main()
    {
        int n = await FetchLengthAsync("https://example.com");
        Console.WriteLine(n);
    }
}
```

三个推论值得记住：

1. **`async` 方法的局部变量会被提升为状态机字段**，所以方法执行期间这些变量都活在堆上（状态机本身是装箱的，除非编译器能证明它在栈上）。这让「一个 `async` 方法持有很多大对象」成为内存热点。
2. **`await` 的路径决定是否真的分配状态机**：如果 `Task` 已完成，`builder` 走同步路径，`state` 不必装箱，开销接近零。
3. **异常会被捕获进状态机**，通过 `builder.SetException` 转成 `Task` 的异常状态，而不是直接抛出。

## 上下文捕获与 ConfigureAwait

`await` 之后代码在哪个线程继续，取决于 `SynchronizationContext.Current` 或 `TaskScheduler.Current`：

- WinForms/WPF：`SynchronizationContext` 是 UI 上下文，续体被 `Post` 回 UI 线程；
- ASP.NET Core：默认没有 `SynchronizationContext`，续体在线程池上跑；
- 控制台程序：同上，线程池；
- ASP.NET（.NET Framework）：有 `AspNetSynchronizationContext`，会切回请求上下文。

```csharp
// 库里不该捕获调用方上下文
static async Task<string> LibraryAsync(HttpClient http)
{
    // 用 ConfigureAwait(false) 避免回到 UI 线程，也避免死锁
    var s = await http.GetStringAsync("https://example.com").ConfigureAwait(false);
    return s.Trim();
}

// UI 事件处理器需要回到 UI 线程，所以不加 ConfigureAwait(false)
private async void Button_Click(object sender, EventArgs e)
{
    var s = await LibraryAsync(HttpClientHolder.Instance);
    label.Text = s;      // 这里必须在 UI 线程，才能访问控件
}
```

在 UI 线程上写 `LibraryAsync(...).Result` 或 `.Wait()` 会**死锁**：主线程阻塞等 `Task` 完成，而续体要回主线程执行，主线程却被占着。这是 `async`/`await` 最经典的事故，`ConfigureAwait(false)` 正是为了让库代码不依赖调用方上下文，从根上避免这个问题。

> 规范是：库代码一律 `ConfigureAwait(false)`，应用层入口（UI 事件、Controller Action）不用。这条约定看起来琐碎，但它是异步代码不出现「偶发卡死」的关键。

## async void 与其他陷阱

**`async void` 只能用于事件处理器。** 它无法被 await，异常会直接抛到 `SynchronizationContext`，通常导致进程崩溃。除了 UI 事件和 `Main`（C# 7.1 起支持 `async Task Main`），一律用 `async Task`。

**`Task.Run` 里的 async lambda 是「异步套异步」。** `Task.Run(async () => await ...)` 返回 `Task`（`Task<Task>` 被解包），但通常你并不需要它——`Task.Run` 的唯一用途是把 CPU 密集工作挪到线程池，I/O 密集操作本来就不占线程，包一层反而多一次调度。

**用 `.Result` / `.Wait()` 同步等待。** 除了死锁风险，还会把异常包装成 `AggregateException`，排查时容易看错栈。要么全链路 `async`，要么用 `GetAwaiter().GetResult()` 至少保留原始异常（但仍然有死锁风险）。

**`async` 方法里用 `lock`。** `lock` 块里不能 `await`（编译器直接报错），因为 `Monitor` 是线程亲和的，`await` 后可能换了线程。异步互斥要用 `SemaphoreSlim.WaitAsync()`。

**`CancellationToken` 不透传。** 一个 `async` 方法如果不接受 `CancellationToken`，就无法被取消；如果接受了却不往下传，上层取消也没用。规范做法是每个异步方法都加参数，并把它传给下一层的异步调用。

**`ValueTask` 被 await 两次。** `ValueTask` 是结构体，为减少分配而生，但只能被消费一次；需要多次读取结果就用 `Task` 或先 `.AsTask()`。同时「不要对 `ValueTask` 调用 `.Result`」——它可能是未完成的，直接取结果会抛异常。

**`Task.WhenAll` 不聚合异常。** 它等待全部完成，但只抛出第一个异常，其他异常只能从各个 `Task` 上取。需要完整错误信息就逐个 `try/catch`，或用 `Task.WhenAll` 后遍历 `tasks` 收集。

## 取消与超时

```csharp
using System;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

class TimeoutDemo
{
    static async Task Main()
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(2));

        try
        {
            var s = await SlowAsync(cts.Token);
            Console.WriteLine(s);
        }
        catch (OperationCanceledException) when (cts.IsCancellationRequested)
        {
            Console.WriteLine("超时或被取消");   // 区分「业务取消」和「真异常」
        }
    }

    static async Task<string> SlowAsync(CancellationToken ct)
    {
        // 把 token 一路传下去，任何一层都能感知取消
        await Task.Delay(10_000, ct);
        return "done";
    }
}
```

.NET 6 之后还有 `Task.WaitAsync(TimeSpan)`，可以在不修改被调方法的情况下加超时；.NET 8 起有 `TimeProvider` 便于测试时间相关逻辑。`OperationCanceledException` 的 `when` 过滤是区分「取消」与「真实故障」的标准写法，不加过滤容易把取消误报成错误。

## 与 JavaScript Promise 的对比

| 维度 | C# Task/async | JavaScript Promise/async |
|---|---|---|
| 底层模型 | 线程池 + I/O 完成端口 + 续体 | 单线程事件循环 |
| 默认并发 | 多线程，CPU 密集也能并行 | 单线程，只对 I/O 有效 |
| 上下文恢复 | 通过 `SynchronizationContext` 决定线程 | 永远回到同一个事件循环 |
| 取消 | 原生支持 `CancellationToken` | 需要 `AbortController`，且只能协作取消 |
| 错误传播 | `Task` 的异常状态，`await` 时重抛 | `Promise` reject，`await` 时重抛 |
| 未处理的错误 | `UnobservedTaskException` 事件 | `unhandledrejection` 事件 |

## 工程上的取舍

`async`/`await` 在 C# 里的最大价值是**让 I/O 密集的服务端程序用少量线程撑住高并发**。代价是「异步会传染」：一个方法改成 `async`，它的调用者也要 `async`，一路向上直到入口。混用同步和异步的边界是最容易出 bug 的地方。

一条可执行的判断：I/O 密集用 `async`，CPU 密集用 `Task.Run` 或 `Parallel`，两者不要互相伪装。CPU 密集的工作包成 `async` 方法只会让调用方以为它不占线程，实际上它一直在占着一个线程池线程。

> 一个简单检查：如果方法里只有 `await` 而没有任何真实的异步 I/O，那它大概率应该写成同步方法；如果方法里有 `Thread.Sleep`，那它一定是写错了。

## 参考资料

- Microsoft Learn：Asynchronous programming with async and await（C# 文档）
- Microsoft Learn：Async/await 与 Task 的底层原理、`ConfigureAwait` FAQ
- Stephen Toub：How Async/Await Really Works in C#（.NET 官方博客）
- 《C# in Depth》（Jon Skeet）：异步与迭代器的编译器实现
