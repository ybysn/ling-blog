---
title: 信号、异步 IO 与 io_uring
slug: signal-and-io-uring
date: 2026-10-21
description: 从信号处理函数的异步语义与 EINTR 讲起，走到 io_uring 的共享环，看清异步 IO 三次演进各自解决什么。
category: 操作系统
tags: [io_uring, 信号, 异步IO]
---

信号能在任意一条指令中间打断线程，随时到来既是它的力量所在，也是麻烦所在：处理函数借用了被中断线程的栈，能调用的函数被 POSIX 严格限定，连 errno 都要自己护住。文章从这里真正的异步语义与 EINTR 讲起，走到 epoll 的局限和 io_uring 的共享环，把异步 IO 这几次演进各自解决了什么问题摆清楚，也给出工程取舍与常见坑。

## 信号：唯一真正的异步机制

信号是 Unix 里唯一能"打断正在运行的线程"的机制。它不依赖线程配合，任何时候都可能到达：`SIGALRM` 来自定时器，`SIGCHLD` 来自子进程退出，`SIGSEGV` 来自硬件异常，`SIGINT` 来自终端。

这个"随时"是它全部力量的来源，也是全部麻烦的来源。信号处理函数运行在**被中断线程的栈上**（除非用 `sigaltstack` 换栈），运行时的现场是随机的一条指令中间。所以 POSIX 规定处理函数里只能调用 async-signal-safe 的函数——`write` 可以，`printf` 不行，`malloc` 绝对不行，因为它们可能正在持有内部锁。

```c
/* 处理 SIGTERM：只置一个标志，真正的工作在主循环里做 */
#include <signal.h>
#include <unistd.h>
#include <errno.h>

static volatile sig_atomic_t stop = 0;

static void on_term(int sig)
{
    int saved = errno;          /* 处理函数可能被任意打断，errno 要保护 */
    (void)sig;
    stop = 1;
    errno = saved;
}

int main(void)
{
    struct sigaction sa = {0};
    sa.sa_handler = on_term;
    sigemptyset(&sa.sa_mask);
    sa.sa_flags = SA_RESTART;   /* 自动重启被中断的系统调用，见下文 */
    sigaction(SIGTERM, &sa, NULL);

    while (!stop) {
        ssize_t n = read(0, buf, sizeof buf);
        if (n < 0 && errno == EINTR) continue;   /* 被信号打断，重试 */
        ...
    }
    return 0;
}
```

`SA_RESTART` 决定了一个关键行为：系统调用被信号打断时，是自动重启还是返回 `EINTR`。有些调用**永远不会**被重启——`select`、`poll`、`epoll_wait`、`sigsuspend` 这些以超时为参数的调用，即使设了 `SA_RESTART` 也会返回 `EINTR`。这个例外列表在 `signal(7)` 里，写服务器程序时必须查一遍。

| 机制 | 方向 | 时机 | 典型用途 |
|---|---|---|---|
| 信号 | 内核/进程 → 进程 | 任意时刻，异步 | 进程终止、超时、子进程通知 |
| `select`/`poll` | 程序 → 内核 | 程序主动查询 | 少量 fd 的 IO 多路复用 |
| `epoll` | 程序 → 内核 | 程序主动查询 | 大量 fd 的事件通知 |
| POSIX AIO | 程序 → 内核 | 提交后轮询/通知 | 老式异步文件 IO，实现质量差 |
| io_uring | 程序 ↔ 内核 | 共享环，批量提交 | 高吞吐异步 IO |

## 从 epoll 到 io_uring

`epoll` 解决的是"哪些 fd 就绪了"，但它本身是同步的：`epoll_wait` 返回后，你还得自己调 `read` 去取数据，而 `read` 可能阻塞，也可能触发一次同步的磁盘读。换句话说，`epoll` 让**网络 IO 非阻塞**，但没有让**实际的数据搬运异步化**。

io_uring（Linux 5.1 引入）把这两件事一起解决了：用户态把"读这个 fd 到这块 buffer"这样的**请求**放进提交队列，内核异步执行完，把**完成事件**放进完成队列。中间不需要任何系统调用。

```c
/* io_uring 的最小骨架（liburing 封装） */
#include <liburing.h>

struct io_uring ring;
io_uring_queue_init(256, &ring, 0);          /* 队列深度 256 */

struct io_uring_sqe *sqe = io_uring_get_sqe(&ring);
io_uring_prep_read(sqe, fd, buf, len, offset);
io_uring_sqe_set_data(sqe, my_ctx);           /* 用户数据，完成时原样带回 */
io_uring_submit(&ring);                       /* 一次系统调用提交一批 */

struct io_uring_cqe *cqe;
io_uring_wait_cqe(&ring, &cqe);
int res = cqe->res;                           /* 结果：字节数或 -errno */
io_uring_cqe_seen(&ring, cqe);
```

这里的核心是**两个环**：提交队列 SQ 和完成队列 CQ，它们都是 `mmap` 出来的共享内存。用户态写 SQ、内核读 SQ；内核写 CQ、用户态读 CQ。两边通过 head/tail 指针同步，不需要系统调用。`io_uring_enter` 只在需要内核"去看一眼"的时候调用（或者设置 `SQPOLL` 让内核线程轮询）。

| 特性 | 作用 | 版本要求 |
|---|---|---|
| SQ/CQ 共享环 | 批量提交，避免每次 IO 一次系统调用 | 5.1 |
| `IORING_SETUP_SQPOLL` | 内核线程轮询 SQ，提交零系统调用 | 5.1 |
| 固定文件（`IOSQE_FIXED_FILE`） | 预注册 fd，省掉每次的 fget/fput | 5.1 |
| 固定缓冲（`io_uring_register_buffers`） | 预注册内存，省掉页表遍历 | 5.1 |
| `IORING_OP_PROVIDE_BUFFERS` | 内核选缓冲，适合网络收包 | 5.7 |
| `IORING_SETUP_IOPOLL` | 轮询模式驱动，绕过中断 | 5.1 |
| 多 shot 与链接请求 | 一次提交执行多个操作 | 5.5 起逐步完善 |

> io_uring 的设计里最"反 Unix"的一点是它把内核和用户态的关系从"调用-返回"改成了"生产者-消费者"。这个改动带来的收益是系统调用次数从 O(请求数) 降到 O(1)，代价是**内核要维护一块长期存在的共享状态**，安全审计面比 `epoll` 大得多——这也是为什么早期不少发行版一度禁用它。

## 一个信号例子：SIGCHLD 与自管道

信号最经典的用法是 `SIGCHLD`：子进程退出时内核给父进程发这个信号，父进程在信号处理函数里 `waitpid`。但 `waitpid` 不是 async-signal-safe 的，而且信号不排队，同时退出三个子进程只会收到一次通知——所以正确处理是循环 `waitpid(-1, &st, WNOHANG)` 直到返回 0。

更现代的写法是**自管道技巧**（self-pipe trick）：在信号处理函数里只做一件事，往一个非阻塞管道写一个字节；主循环用 `epoll` 监听这个管道的读端。这样所有真正的处理逻辑都回到正常的事件循环里，既有信号的异步通知能力，又避免了信号处理函数的限制。这个模式被 Nginx、Node.js 的 libuv 等广泛使用，也是"把异步转成同步事件"的标准手法。

## 工程取舍

io_uring 不是"更快的 epoll"。选型时要看负载形状：

- **请求数少、每个请求都很大**（比如每次读 1MB）：系统调用开销本来就不占主导，收益有限；
- **大量小请求**（比如数据库的随机 4KB 读）：系统调用开销占主导，收益明显；
- **需要 `fsync` 落盘语义**：io_uring 的 `IORING_OP_FSYNC` 可以把 fsync 也批进去，配合链接请求能实现"写完再刷"；
- **跨平台**：io_uring 是 Linux 独有的，Windows 的 IOCP、FreeBSD 的 kqueue 各有对应物，用 libuv 之类的库能屏蔽差异。

> 现实中的坑：io_uring 在容器里可能被 seccomp 策略拦掉，`io_uring_setup` 返回 `EPERM`；旧版 Docker 的默认 seccomp profile 就禁用了它。另外内核 5.4 之前的实现有不少已知 bug，生产环境建议至少 5.10。

## 常见坑

- **信号处理里用了非 async-signal-safe 函数**：`malloc`、`printf`、`free` 都会在持有内部锁时被信号打断，重入后死锁。要么只置标志，要么用 `sig_atomic_t` 加 `write`。
- **`SA_RESTART` 不是万能的**：`select`、`poll`、`epoll_wait`、`accept`、`read` 在慢设备上被信号打断后的行为各不相同，`signal(7)` 里有一张表，写网络程序时值得对照一遍。
- **信号是排队还是不排队**：标准信号（`SIGINT` 这类）不排队，连续发两次只算一次；实时信号（`SIGRTMIN` 起）排队。做"每来一个事件发一个信号"的设计时，标准信号会丢事件。
- **`volatile sig_atomic_t` 不是线程安全的**：它是为信号处理设计的，多线程之间共享状态要用 `atomic_bool`。
- **`EINTR` 忘了重试**：`read`、`write`、`accept`、`connect`、`sem_wait` 都可能返回 `EINTR`，被信号打断是正常事件。用 `TEMP_FAILURE_RETRY` 宏包一层。
- **io_uring 的 `cqe->res` 是负数 errno**：成功返回字节数，失败返回 `-EIO` 这种负值，不要直接和 `-1` 比较。
- **CQ 满了会丢完成事件**：CQ 的容量默认是 SQ 的两倍，但如果用户不取，内核会停止提交。要么及时 `io_uring_cqe_seen`，要么用 `io_uring_cq_advance` 批量推进。
- **`IORING_SETUP_SQPOLL` 需要特权**：早期需要 `CAP_SYS_ADMIN`，5.11 之后普通用户也可以创建（但仍有 `RLIMIT_MEMLOCK` 限制）。
- **固定缓冲的地址必须页对齐**，且注册后不能 `munmap`，否则内核会访问到无效页。

> 调试 io_uring 程序的顺序建议是：先看 `io_uring_setup` 是否成功（`strace -e io_uring_setup`），再看 `io_uring_enter` 的返回值，最后看 `cqe->res`。三者中任何一个出问题都会表现为"程序挂住不动"，因为等待完成事件的调用不会返回。

## 参考资料

- Linux man-pages：`signal(7)`、`signal-safety(7)`、`io_uring_setup(2)`、`io_uring_enter(2)`、`io_uring_cqe_seen(3)`
- Jens Axboe 的 io_uring 设计与文档：`Documentation/userspace-api/io_uring/`
- liburing 仓库与示例：https://github.com/axboe/liburing
- 《Linux/UNIX 系统编程手册》（TLPI）· 第 20~22 章 信号

