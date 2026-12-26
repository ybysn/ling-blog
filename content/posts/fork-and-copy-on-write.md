---
title: fork 与写时复制
slug: fork-and-copy-on-write
date: 2026-10-22
description: fork 复制地址空间的代价催生了写时复制。从页表标志与缺页处理讲清 COW 实现，以及它为何仍是核心机制。
category: 操作系统
tags: [fork, 写时复制, 进程]
---

一个占了 2GB 内存的进程调用 fork，如果内核老老实实把整块地址空间复制一遍，就要花掉几百毫秒和同等大小的额外内存——而紧随其后的往往是一次 execve，刚拷完的内容立刻被丢弃。写时复制正是为这种浪费而生：fork 时只动页表，父子共享同一批物理页，谁先写谁再付缺页的代价。这篇讲清 PTE 上如何标记、缺页处理里的复用优化，以及这套思路后来扩散到了哪些地方。

## fork 的代价从哪里来

最朴素的 `fork` 实现是：分配一整套新的页表，把父进程的每一页物理内存复制一份，子进程的页表指向副本。这个方案的正确性没有问题，但代价与进程的内存大小成正比。

设想一个 2GB 的 Java 进程执行 `fork`：内核要分配 2GB 物理页、逐页拷贝、重新建立 52 万个页表项。即使内存带宽有 20GB/s，拷贝本身也要几百毫秒，而且还要额外吃掉 2GB 内存。更糟的是，绝大多数 `fork` 之后立刻跟着 `execve`——刚复制出来的 2GB 马上被丢弃，纯属浪费。

写时复制（Copy-On-Write，COW）把这次复制推迟了：`fork` 时**只复制页表项，不复制物理页**，父子进程的 PTE 指向同一批物理页，同时把两边的页都标成**只读**。谁要写，谁触发缺页，缺页处理程序此时才为它单独分配一页并拷贝内容。

| 方案 | fork 成本 | 写成本 | 内存占用 |
|---|---|---|---|
| 直接复制 | O(内存大小) | 无额外 | 翻倍 |
| 写时复制 | O(页表项数) | 每页一次缺页 + 拷贝 | 按实际写入量增长 |
| `vfork` | O(1) | 父子共享地址空间 | 几乎为零，但极危险 |

`vfork` 是更激进的版本：父子完全共享地址空间，子进程在 `exec` 或 `exit` 之前父进程被挂起。它只适合"fork 后立刻 exec"这一种场景，一旦子进程在 exec 前修改了任何变量，父进程的现场就被污染了，属于典型的用正确性换性能。

> COW 的收益可以精确衡量：`fork` 的成本从"进程的物理内存大小"降到了"进程的页表项数量"。一个 2GB 的进程有 52 万个 PTE，复制页表大约是几毫秒，而复制 2GB 内存是几百毫秒——两个数量级的差别。

## 页表上怎么标记

x86-64 的 PTE 里没有专门的"COW 位"，Linux 用的是**去掉可写位 + 增加引用计数**的组合：

- `fork` 时，父进程的 PTE 调用 `ptep_set_wrprotect()` 清除 `_PAGE_RW` 位；
- 子进程的 PTE 复制父进程的，同样不可写；
- 物理页的 `_refcount` 被加一（两边的 PTE 各持有一次引用）。

之后任意一方写入，CPU 报 page fault，`do_wp_page()` 检查：

1. 这个 VMA 是不是私有的？共享映射的写是正常行为，不走 COW；
2. 页的引用计数是不是 1？如果是，说明只有自己在用，直接把 PTE 改回可写就行（这叫 **reuse** 优化，省掉一次拷贝）；
3. 否则分配新页、拷贝内容、把 PTE 指向新页并设为可写、原页引用计数减一。

```c
/* 观察 COW：fork 前后 RSS 与页表的变化 */
#include <stdio.h>
#include <unistd.h>
#include <sys/wait.h>

int main(void)
{
    static char buf[1 << 20];        /* 1MB 的 BSS，初始是零页 */
    printf("before fork: pid=%d\n", getpid());

    pid_t pid = fork();
    if (pid == 0) {
        buf[0] = 1;                  /* 这一下才触发 COW 缺页 */
        _exit(0);
    }
    waitpid(pid, NULL, 0);
    printf("after fork: buf[0]=%d\n", buf[0]);
    return 0;
}
```

## 内核里 COW 的特殊处理

内核自己的 `fork` 不走 COW 的那套用户态路径，而是 `copy_process()` 里复制页表，用 `copy_page_range()` 遍历父进程的 VMA。有两个细节值得知道：

**零页（zero page）**：BSS 段和匿名映射初始指向全局的零页，它的引用计数极高，任何写入必然触发 COW。这解释了为什么一个刚 `malloc` 了大块内存的进程 RSS 很小——只有真正写过的页才被分配。

**KSM（Kernel Samepage Merging）**：内核线程 `ksmd` 扫描匿名页，把内容相同的页合并成一页并标为 COW。虚拟化场景里开 KSM 能省大量内存（多个虚拟机的相同页），但合并本身要 CPU，且合并后的页一旦被写就要重新拆分，是典型的"用 CPU 换内存"。

> COW 不是没有代价的。`fork` 之后的第一次写入会触发缺页，这次缺页要进内核、分配页、拷贝 4KB，比直接写慢两个数量级。所以对"fork 后立刻大量写"的程序，COW 反而比直接复制更慢——这种场景下 `vfork` 或 `posix_spawn` 才是正解。

## COW 在别处的身影

写时复制的思想远不止于 `fork`：

| 场景 | 怎么用 COW |
|---|---|
| `fork` | 父子共享物理页，写时分离 |
| `execve` 后的数据段 | 私有映射，写时分配并置可写 |
| 容器镜像 | overlayfs 的 lowerdir 只读共享，写时 copy-up |
| 内存去重 | KSM 把内容相同的匿名页合并，写时拆分 |
| 文件系统 | reflink（Btrfs/XFS 的 `cp --reflink`） |
| 虚拟机 | 快照、内存去重 |

`reflink` 特别值得注意：`cp --reflink=always` 在 Btrfs 或 XFS 上复制一个 10GB 的文件，瞬间完成且不占额外空间——因为它复制的是 extent 的引用计数，和 COW 的引用计数是一回事。

容器镜像是另一个好例子。overlayfs 把只读的镜像层叠在下层，容器启动时并不复制任何文件，只建立一个 merged 视图；只有当容器要修改某个文件时，才把那一层文件 copy-up 到可写层。这和 `fork` 之后的第一次写入在机制上完全同构：**共享 + 延迟分离 + 引用计数**。

回到 `fork` 本身，还有一类细节值得留意：`fork` 之后子进程会继承父进程打开的所有文件描述符，但共享的是同一个 `struct file`（即共享文件偏移量）。两个进程各自 `read` 同一个 fd 会交替推进同一个偏移，这是很多"父子进程读同一个日志文件"出错的根源。想各自独立读，得在 `fork` 后重新 `open`，或者用 `O_CLOEXEC` 配合 `exec` 换程序。

## 常见坑

- **`fork` 在信号处理函数里调用不安全**：`fork` 本身是 async-signal-safe 的，但它在多线程程序里只复制调用线程，其它线程持有的锁在子进程里永远是锁着的状态。之后子进程一碰这些锁就死锁。正确做法是 `posix_spawn`。
- **`vfork` 的子进程不能 `return`**：`return` 会修改栈，而栈是父子共享的。必须 `_exit()`。
- **大页与 COW 不兼容**：透明大页（THP）会在缺页时按 2MB 分配，一次 COW 要拷贝 2MB 而不是 4KB。MySQL 等程序在 `fork` 密集时建议关掉 THP。
- **`fork` 失败但 errno 是 `ENOMEM`**：可能是 `vm.max_map_count` 到了上限（每个 VMA 都要记账），而不是真的没内存。
- **COW 缺页的延迟尖刺**：`perf stat -e page-faults` 能看到缺页数量，`/proc/vmstat` 里的 `pgfault`、`pgmajfault` 能区分主缺页（要读盘）和次缺页（只分配页）。COW 触发的是次缺页，数量大但延迟低。

> 想直观感受 COW 的效果，可以在 Linux 上跑 `time cp --reflink=always bigfile copy` 与 `time cp bigfile copy` 对比。前者几乎不耗时，后者要等数据搬完。这个对比能把"引用计数 + 写时分离"的成本模型讲得很清楚。

## 参考资料

- Linux man-pages：`fork(2)`、`vfork(2)`、`clone(2)`、`posix_spawn(3)`
- 《Linux/UNIX 系统编程手册》（TLPI）· 第 24 章 进程的创建
- Linux 内核源码：`mm/memory.c` 的 `do_wp_page()`、`kernel/fork.c` 的 `copy_process()`
- 《Operating Systems: Three Easy Pieces》· 第 6 章 机制：受限直接执行、第 23 章 虚拟内存细节
