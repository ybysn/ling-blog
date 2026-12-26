---
title: xv6 导读：一个教学内核的全貌
slug: xv6-os-tour
date: 2026-10-27
description: 顺着启动、陷阱、进程、内存与文件系统五条线索，看清一个可运行的教学内核如何把操作系统概念落到代码上。
category: 操作系统
tags: [xv6, 操作系统, 内核]
---

进程、页表、系统调用在教科书里分章讲完，概念之间仍是断的；只有一份跑得起来、能调度进程、能落盘读写的小内核摆在面前，它们才连得起来。xv6 为可读性放弃了性能，用约一万行 RISC-V 代码装下操作系统的全部主干。这篇沿启动、陷阱、进程调度、内存与文件系统五条线索走一遍，也给出先看数据结构再看控制流的读法建议。

## 为什么值得读 xv6

xv6 是 MIT 6.1810（原 6.S081）课程用的教学内核，代码量大约一万行，是 RISC-V 版本，跑在 QEMU 上。它没有 Linux 那样复杂的调度器、没有虚拟化、没有复杂的内存管理，但它是一个**真正能启动、能跑进程、能读写文件**的内核。

读 xv6 的价值不在于学到某个具体算法，而在于把教科书上割裂的概念串成一条线：`fork()` 到底做了什么？系统调用怎么进入内核？页表在什么时候切换？磁盘上的 inode 如何变成内存里的 `struct inode`？

> 读内核代码的正确姿势是**先看数据结构，再看控制流**。数据结构决定了问题的形状，控制流只是在形状里走一遍。xv6 的每个子系统都只有两三个关键结构体，先记住它们，读起来会顺畅很多。

它的取舍也很明确：为了可读性，xv6 放弃了性能。比如 `sleeplock` 用一个自旋锁保护睡眠队列，`fork` 直接复制整个地址空间，文件系统用最简单的日志实现崩溃一致性。

## 启动：从 M 模式到 C 代码

xv6 的启动路径很短：

| 阶段 | 入口 | 做了什么 |
|---|---|---|
| QEMU 加载 | `0x80000000` | 载入 `kernel.elf`，CPU 处于 M 模式 |
| `entry.S` | `_entry` | 给每个 hart 分配 4KB 栈，跳 `start()` |
| `start.c` | `start()` | 配置 M 模式寄存器、时钟中断、委托权限，降级到 S 模式 |
| `main.c` | `main()` | 初始化内存、进程、陷阱、中断、块设备、文件系统，最后 `scheduler()` |

`start()` 里有个细节：它把 `mstatus` 的 MPP 字段设为 S 模式，把 `mepc` 设为 `main`，再执行 `mret`，这样 CPU 就"返回"到了 S 模式的 `main` 函数——这其实是把降级伪装成一次中断返回。

`main()` 里各子系统的初始化顺序是有依赖的：`kinit()` 必须先于 `kvminit()`，因为页表分配要从物理内存池里拿页；`plicinit()` 要在 `plicinithart()` 之前；`userinit()` 必须在文件系统初始化之后，因为它要创建第一个进程并加载 init 程序。

值得一提的是 xv6 没有 bootloader，QEMU 的 `-kernel` 参数直接把 ELF 载入内存并跳到入口。真实的机器上这一步由 UEFI 或 GRUB 完成，它们要处理的事包括：探测内存布局、把内核解压到正确地址、把设备树或命令行参数放进寄存器。xv6 跳过了这些，所以它的"启动"只占几百行代码，读起来没有干扰。

```bash
# 编译并运行 xv6（需要 riscv64 工具链与 qemu-system-riscv64）
make qemu
# 也可以单独启动，便于挂 gdb
make qemu-gdb
# 在另一个终端里
riscv64-unknown-elf-gdb kernel/kernel -ex "target remote :26000"
```

## 陷阱：用户态与内核态的桥

xv6 里所有"从用户态陷入内核"的路径都汇到 `usertrap()`，反过来回用户态走 `usertrapret()`。这条路径上的三个寄存器是核心：

- `stvec`：S 模式陷阱入口地址，`trap.S` 里的 `uservec` 被装在这里；
- `sepc`：陷入时的 PC，返回时 `sret` 从这里继续执行；
- `sscratch`：保存内核栈指针，`uservec` 靠它完成"换栈"。

`uservec` 做的工作很紧凑：把用户寄存器存到 `trapframe`，从 `sscratch` 取出内核栈，再跳到 `usertrap()`。`trapframe` 每个进程一份，地址放在 `sscratch` 里（换栈前先把值读出来）。

> 陷阱框架里最容易读错的一点是：`trapframe` 不在内核栈上，而是在进程结构体里单独分配的一页。这样即使内核栈溢出，`trapframe` 里的用户寄存器也不会被破坏。Linux 的 `pt_regs` 放在内核栈上，xv6 的选择更简单也更安全。

系统调用就是陷阱的一个子集：用户态执行 `ecall`，`scause` 为 8，`usertrap` 判断后进入 `syscall()`，从 `a7` 取系统调用号，从 `a0~a5` 取参数，查 `syscalls` 表分发。

## 进程与调度

xv6 的进程结构体 `struct proc` 是全书最重要的结构之一，几个字段要记住：

| 字段 | 作用 |
|---|---|
| `state` | UNUSED / SLEEPING / RUNNABLE / RUNNING / ZOMBIE |
| `pagetable` | 该进程的页表（satp 指向它） |
| `kstack` | 内核栈，一页 |
| `trapframe` | 用户寄存器现场 |
| `context` | 内核上下文，供 `swtch` 切换 |
| `ofile[]` | 打开文件表 |
| `cwd` | 当前目录的 inode |

调度是 `scheduler()` 里的一个死循环：遍历进程表，找 `RUNNABLE` 的进程，用 `swtch(&cpu->context, &p->context)` 切过去。`swtch` 只保存 callee-saved 寄存器（`ra`、`sp`、`s0~s11`），因为调用它的时候编译器已经把 caller-saved 的寄存器存到栈上了。

`fork()` 在 xv6 里非常直白：分配 `proc`、复制 `trapframe`、`uvmcopy()` 复制整个地址空间、复制文件表、把子进程状态设为 `RUNNABLE`。没有写时复制，内存直接翻倍——这是教学内核的取舍。

每个进程还有一个用户态栈页，在 `exec()` 里通过 `uvmalloc` 分配到 `USERSTACK` 顶部，`exec` 会把 `argv` 字符串和指针数组压到栈上，并在返回用户态前设置 `a0`（argc）和 `a1`（argv 指针）。这段代码是理解"程序启动时栈上到底有什么"的最佳材料，比看 ABI 文档直观得多。

## 内存与文件系统

`kalloc` 管理物理页，`vm.c` 负责页表。`kvminit()` 用 `kvmmake()` 建立内核页表，把设备寄存器和物理内存做恒等映射（虚拟地址等于物理地址），这样内核访问内存不需要翻译。用户进程的页表则是 `uvmcreate()` 新建，`uvmalloc()` 逐页分配，`uvmcopy()` 在 fork 时复制。

文件系统是 xv6 里层次最多的一块：

| 层 | 文件 | 职责 |
|---|---|---|
| 块缓冲 | `bio.c` | 缓存磁盘块，LRU 淘汰 |
| 日志 | `log.c` | 崩溃一致性，先写日志再落盘 |
| inode | `fs.c` | 目录、文件、路径解析 |
| 文件描述符 | `file.c` | 把 inode 包装成可读写对象 |
| 系统调用接口 | `sysfile.c` | `open`、`read`、`write`、`link` |

`log.c` 的日志只支持一个事务，并且要求所有写操作都先 `begin_op()`、再 `log_write()`、最后 `end_op()`。崩溃恢复在 `initlog()` 里完成：如果日志里有已提交的事务，就把日志里的块重放到磁盘。这个设计简单到可以手推证明，代价是并发性能很差。

## 常见坑与读法建议

- **不要一开始就通读全部代码**。先读 `main.c` 建立地图，再挑一条线（比如 `fork`）纵向读穿。
- **`uvmcopy` 里忘了清 PTE 的 PTE_U 标志**，会让内核页被用户态访问到，这是安全漏洞。
- **`sleeplock` 不是自旋锁**。它在 `acquiresleep` 里释放自旋锁并睡眠，所以持有 sleeplock 时不能再拿别的 sleeplock，否则可能死锁。
- **`swtch` 切换后返回的位置**是上次调用 `swtch` 的下一行，不是函数开头。理解这一点才能看懂调度器为什么看起来"从循环中间醒来"。
- **`trapframe` 与 `context` 不同**：前者是用户态到内核态的现场，后者是内核线程之间的切换现场，别混。

> 读完之后最好的检验方式是动手改一个功能：把 `fork` 改成写时复制、加一个系统调用、或者给 `sleeplock` 换成 futex 式的实现。改过一遍，才算真的读懂。

## 参考资料

- MIT 6.1810 / xv6-riscv 源码与教材：`xv6: a simple, Unix-like teaching operating system`（Russ Cox, Frans Kaashoek, Robert Morris）
- xv6-riscv 官方仓库：https://github.com/mit-pdos/xv6-riscv
- MIT 6.1810 课程实验页：https://pdos.csail.mit.edu/6.1810/
- 《Operating Systems: Three Easy Pieces》· 第 4、13、26 章
