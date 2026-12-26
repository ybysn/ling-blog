---
title: Rust async 与 Future 模型：惰性状态机与轮询驱动
slug: rust-async-future
date: 2026-10-26
description: 解释 Rust 的 Future 为什么是惰性的、poll 与 Waker 如何协作、执行器与运行时如何分工，以及 Send 边界和取消语义这些工程坑。
category: 编程语言
tags: [Rust, async, 并发]
---

写下一个 async 函数却忘了 .await，它一行都不会执行——Rust 的 Future 在第一次被 poll 之前只是被构造出来而已。这份惰性意味着可以随意传递、组合、丢弃一个尚未运行的 future，取消因此成了默认行为。这篇解释 poll 与 Waker 如何配合推进任务、编译器把 async fn 与 .await 展开成什么形态、执行器与运行时各自负责哪一层，以及 Send 边界、取消语义这些工程上真正会踩的坑。

## 惰性的 Future

Rust 的 `Future` 是一个只有三个部件的 trait：

```rust
pub trait Future {
    type Output;
    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output>;
}
```

`Poll` 只有两个变体：`Poll::Ready(T)` 表示算完了，`Poll::Pending` 表示还等着。关键在于**调用 `poll` 不会推进任务，只是问一次「现在好了吗」**。这带来一个反直觉的结论：

```rust
async fn work() {
    println!("被执行了");
}

fn main() {
    let fut = work();   // 仅仅是构造了一个状态机，什么都没打印
    println!("future 已创建但未运行");
    // fut 在此被 drop，永远没有执行
}
```

对比 JavaScript 的 `Promise`：`new Promise(...)` 的回调会立即执行，结果被存下来；Rust 的 `async` 块在第一次被 `poll` 之前一行都不跑。所以 Rust 里写一个 `async fn` 却忘记 `.await` 或交给运行时，编译器会给出 `unused_must_use` 警告，因为它真的什么都没做。

> 惰性不是细节而是设计核心：它让 future 可以在被轮询前自由地传递、组合、放弃，也让「取消」天然成为默认行为——丢掉 future 就等于取消，不需要额外的取消协议。

## poll、Waker 与执行器

如果只有 `poll`，那就得死循环空转。真正的推进靠 `Waker`：`poll` 返回 `Pending` 时，future 必须先把 `cx.waker()` 克隆保存下来，等某个事件源（epoll 就绪、定时器到期、另一个任务完成）触发时调用 `waker.wake()`，执行器收到唤醒后重新调度这个任务。

分工因此非常清晰：

| 角色 | 职责 | 由谁提供 |
|---|---|---|
| `Future` | 描述一段可能挂起的计算 | 用户代码、标准库组合器 |
| `Waker` | 事件就绪后通知执行器 | 事件源（epoll 封装、timer 驱动） |
| 执行器 Executor | 保存任务、轮询、被唤醒后重新入队 | `tokio`、`async-std`、`smol` |
| 运行时 Runtime | 把执行器和 reactor、定时器、线程池打包 | 通常是 `tokio::runtime::Runtime` |

一个最小可运行的例子（`Cargo.toml` 里加 `futures = "0.3"`）：

```rust
use futures::executor::block_on;
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll};

struct YieldNow(bool);

impl Future for YieldNow {
    type Output = ();
    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        if self.0 {
            Poll::Ready(())
        } else {
            self.0 = true;
            cx.waker().wake_by_ref();   // 通知执行器：可以再来一次
            Poll::Pending
        }
    }
}

fn main() {
    block_on(async {
        YieldNow(false).await;          // 第一次 poll 返回 Pending，第二次 Ready
        println!("yield 完成");
    });
}
```

`block_on` 是极简执行器：它轮询到 `Ready` 为止。`tokio` 做的事本质上一样，只是把轮询任务放进工作窃取线程池，并用 epoll/kqueue 驱动真实的 I/O 事件。

## async/await 被编译成什么

`async fn` 会被编译器改写成「返回一个实现了 `Future` 的匿名类型」，函数体被切成若干个状态，每个 `.await` 都是一个可能的挂起点。状态机的状态就是「执行到第几个 await」，局部变量在挂起时需要保存，所以编译器把它们放进一个 enum 变体里。

这解释了几件事：

- **Future 的大小是编译期确定的**，等于各状态局部变量的最大值，不是动态分配的，但可能非常大；
- **跨 `await` 持有的局部变量会被存进状态机**，所以它们的类型必须满足 `Send`（多线程运行时）；
- **`async fn` 在 trait 里长期受限**，因为返回的匿名类型无法直接命名，直到 Rust 1.75 才支持 `async fn in trait`（RPITIT），但仍不支持直接用于 `dyn` 对象。

关于 `Pin`：因为状态机里可能出现自引用（一个状态持有指向另一个字段的引用），移动 future 会让这些引用失效。`Pin<&mut Self>` 的语义就是「承诺不再移动它」，这也是为什么手写 `Future` 时签名里必须有 `Pin`。绝大多数业务代码感知不到，只有自己实现 `Future` 或用 `async` 生成器时才会碰到。

> `Pin` 是 Rust 里少数「必须读懂才能写」的概念，但它只服务于自引用结构。用 `Box::pin` 把 future 固定到堆上，是新手最安全的做法。

## 运行时选择的取舍

| 运行时 | 特点 | 适用场景 |
|---|---|---|
| `tokio` | 生态最全，`#[tokio::main]` 一行起服务，多线程工作窃取 | 服务端、网络程序、gRPC、数据库 |
| `async-std` | API 更接近标准库，已进入维护模式 | 学习、轻量工具 |
| `smol` | 依赖少、编译快、易嵌入 | 嵌入式、库内部实现 |
| `embassy` | 无标准库、面向 MCU | 嵌入式裸机 |

标准库只有 `Future`、`Poll`、`Context`、`Waker` 和 `async`/`await` 语法，**不包含运行时**。这意味着「选运行时」是 Rust 异步工程里的一个真实决策，而且它很容易污染整个依赖树：一个库如果硬绑 `tokio`，调用方就没法换。成熟做法是库只暴露 `Future`，把运行时留给二进制程序。

运行时内部还有一个必须理解的参数：多线程运行时是**协作式调度**，任务只有在 `.await` 处才会让出。一个长时间不让出的循环会饿死整个工作线程。

```rust
// 错误：同步阻塞把工作线程卡住，其他任务全部排队
async fn bad() {
    std::thread::sleep(std::time::Duration::from_secs(1));
}

// 正确：让出给其他任务
async fn good() {
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
}

// 正确：确实需要阻塞时，挪到阻塞线程池
async fn blocking_ok() {
    tokio::task::spawn_blocking(|| std::thread::sleep(std::time::Duration::from_secs(1)))
        .await
        .unwrap();
}
```

## 常见坑

**在 `async` 里用标准库的阻塞原语。** `std::sync::Mutex` 的 `lock()` 会阻塞线程，且 guard 不是 `Send`，跨 `await` 持有它还会直接编译失败。异步场景应使用 `tokio::sync::Mutex`（或干脆重构掉共享可变状态），但要注意异步锁比同步锁贵，能用消息传递就不要用锁。

**跨 `await` 持有非 `Send` 类型。** `Rc<T>`、`RefCell` 的借用、`std::sync::MutexGuard` 都不能跨线程，多线程运行时要求 future 是 `Send`。报错信息通常长得很难读（`future cannot be sent between threads safely`），定位方法是看提示里那个「has type `X` which is not `Send`」的变量名。

**误以为 async 能加速 CPU 计算。** 异步解决的是「等」的成本，不是「算」的成本。CPU 密集任务应该丢给 `spawn_blocking` 或独立的 rayon 线程池，否则它会占住工作线程，让同一线程上的几百个网络任务全卡住。

**取消语义。** `tokio::select!` 或超时放弃一个 future，等于在它挂起点丢弃状态机，`Drop` 会被调用但后续清理逻辑不会执行。比如「先扣款再写订单」的流程，如果在两者之间被取消，就会出现不一致。正确做法是把关键步骤放进一个不可中断的短任务，或者使用带补偿逻辑的事务模式。

**`#[tokio::main]` 的默认线程数。** 多线程运行时默认按 CPU 核数创建 worker。容器里 CPU limit 生效而 `nproc` 看到的是宿主机核数时，会创建过多线程导致上下文切换严重，需要显式设置 `worker_threads`。

**`tokio::spawn` 要求 `'static`。** 传给 `spawn` 的 future 不能借用局部变量，必须 `move` 进去或使用 `Arc` 共享。这是所有权规则在异步上的延伸，不是运行时的限制。

## 工程上的判断标准

一个粗略的决策顺序：I/O 密集且并发量在几千以上，用 `tokio` 值得；并发量只有几十、逻辑以同步为主，用线程池更简单；需要极小的二进制体积或嵌入场景，考虑 `smol` 或 `embassy`；只是写个 CLI 工具偶尔发几个请求，`ureq` 之类的同步客户端比引入一整套异步运行时更划算。

> 异步是有成本的：状态机让二进制变大、编译变慢、错误信息变难读。它换来的是海量并发 I/O 下的内存占用与调度效率。不要因为「新」而用它。

## 参考资料

- The Rust Programming Language：Chapter 17 Fundamentals of Asynchronous Programming
- Rust 标准库文档：`std::future::Future`、`std::task::Poll`、`std::pin::Pin`
- Rust 官方 Asynchronous Programming in Rust（async-book）：Executors and System IO
- Tokio 官方文档：Runtime、`spawn_blocking`、Shared state
