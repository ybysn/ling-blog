---
title: eBPF：内核可编程观测
slug: ebpf-observability
date: 2026-10-25
description: eBPF 把内核变成可编程的观测点。从验证器、helper 与 map 三大构件讲清挂载方式与观测脚本的取舍。
category: 操作系统
tags: [eBPF, 观测, Linux]
---

要问清一个系统调用在内核里到底耗了多久，早年只有三条路：改源码重编、写个模块塞进去、或者将就用现成的采样工具。前两条门槛高又危险，第三条能看到的有限。eBPF 换个思路，把一台受限的虚拟机安在内核里，用户态交上来的字节码先被验证器逐路径证明安全，才允许挂到事件上跑。文章讲清程序、映射表与挂载点这三样东西如何分工，临时排查与长期监控该怎么挑挂载方式，以及动手写脚本时会撞上的那些坑。

## 为什么内核需要一个虚拟机

在没有 eBPF 之前，想观测内核行为只有几条路：改内核源码重新编译、写内核模块、或者用 `perf`、`ftrace` 这类内置设施。前两者门槛高、风险大，后者能力有限。

eBPF 的思路是：**在内核里放一个受限的虚拟机**，用户态把字节码送进去，内核校验器检查安全性后把它 JIT 成本地指令挂到某个事件上执行。程序不能随意调内核函数，只能通过 helper 函数访问白名单里的内核能力。

这个设计的精妙之处在于安全边界是**静态可证明**的：验证器会做一遍抽象解释，证明程序不会越界访问、不会死循环、不会泄露内核指针。所以 eBPF 程序可以在生产环境常驻，不需要担心它把内核搞崩。

验证器的这套证明不是形式化方法意义上的"证明"，而是对每条路径做区间分析：寄存器里存的是标量还是指针、指针指向哪个对象的哪个偏移、偏移是否在对象边界内、map 访问前是否做过空检查。只要有一条路径无法证明，整个程序就被拒绝，这是它宁可误杀也不放行的策略。

> eBPF 的适用场景是「低开销、高频率、在内核路径上」的观测：系统调用延迟分布、TCP 重传统计、调度延迟、文件系统 IO 分布。它不是用来替代应用层 APM 的，而是补上应用看不见的那一段。

## 三大构件：程序、Map、挂载点

| 构件 | 作用 | 关键约束 |
|---|---|---|
| eBPF 程序 | 挂载到事件上执行的字节码 | 指令数上限、无循环（早期）、只能调 helper |
| Map | 内核与用户态共享数据的结构 | 类型固定（哈希、数组、perf buffer 等） |
| 挂载点 | 决定程序何时执行 | kprobe、tracepoint、perf_event、socket filter 等 |

程序与 map 的交互通过 `bpf_map_lookup_elem`、`bpf_map_update_elem`、`bpf_map_delete_elem` 这三个 helper。内核 5.8 之后还引入了 BPF ring buffer（`bpf_ringbuf_output`），比 `perf_event_output` 更适合高吞吐事件流。

为什么不用用户态直接读内核数据？因为内核里没有"对象引用"的概念：一个 `struct task_struct *` 的地址只在内核地址空间有效，而且进程一退出就悬空了。eBPF 的约定是程序在事件发生的瞬间把需要的数据**拷贝进 map**，用户态读的是快照。这个约定决定了所有观测脚本的写法：先想清楚要记录哪几个字段，而不是试图把整个结构体带出来。

## 挂载点选择：kprobe 还是 tracepoint

这是 eBPF 实践里第一个真正的取舍：

| 类型 | 稳定性 | 灵活性 | 典型用途 |
|---|---|---|---|
| kprobe | 低（绑定内核函数名与偏移） | 高（任意函数） | 临时排查、原型验证 |
| kretprobe | 低 | 高 | 函数返回值、耗时统计 |
| tracepoint | 高（内核承诺的稳定接口） | 中（只能挂在预置点） | 长期运行的生产监控 |
| raw tracepoint | 高 | 较高 | 需要原始参数时 |
| BTF + fentry/fexit | 高 | 高 | 现代内核推荐，基于类型信息 |

> kprobe 的坑在于**内核函数签名会随版本变化**：同一个 `tcp_retransmit_skb` 在不同内核里参数可能不同，依赖它的脚本升级内核后就挂不上。生产脚本优先用 tracepoint 或 fentry，把 kprobe 留给临时诊断。

`fentry` 依赖 BTF（BPF Type Format），需要内核开启 `CONFIG_DEBUG_INFO_BTF`，运行时检查 `/sys/kernel/btf/vmlinux` 是否存在。

## 用 bpftrace 快速上手

bpftrace 是 eBPF 的高级语言前端，一行脚本就能完成挂载、统计、输出：

```bash
# 统计各进程的系统调用次数（5 秒）
sudo bpftrace -e 'tracepoint:syscalls:sys_enter_* { @[comm] = count(); } interval:s:5 { exit(); }'

# 统计 read() 的延迟分布（纳秒，log2 直方图）
sudo bpftrace -e '
tracepoint:syscalls:sys_enter_read  { @start[tid] = nsecs; }
tracepoint:syscalls:sys_exit_read   { @ns = hist(nsecs - @start[tid]); delete(@start[tid]); }
'

# 观察 TCP 重传（内核函数名随版本可能不同，先确认再挂）
sudo bpftrace -e 'kprobe:tcp_retransmit_skb { @[comm] = count(); }'

# 列出可用的 tracepoint 与 kprobe 点
sudo bpftrace -l 'tracepoint:tcp:*' | head
```

`hist()` 输出的是 log2 桶，看分布比看平均值靠谱得多——平均值会把长尾完全掩盖掉。

`bpftrace` 的语法里有两个约定值得记住：`@` 开头的是 map，不带键的 `@x` 是全局聚合，带键的 `@start[tid]` 是每线程一项；`delete(@start[tid])` 用来清掉已经配对的记录，否则 map 会一直增长。另外 `tid` 是内核线程 ID，不是用户态 `pthread_t`，用 `pid` 时同理——`bpftrace` 里 `pid` 指进程，`tid` 指线程。

## 用 bcc 写完整程序

需要复杂逻辑（多事件关联、自定义数据结构）时，用 bcc 的 Python 前端 + C 后端：

```c
/* 统计每个进程的 openat 次数，输出到 map */
#include <uapi/linux/ptrace.h>

BPF_HASH(counts, u32);              /* key: pid, value: u64 */

int trace_openat(struct pt_regs *ctx, int dfd, const char *filename)
{
    u32 pid = bpf_get_current_pid_tgid() >> 32;
    counts.increment(pid);
    return 0;
}
```

```bash
# 查看挂载是否成功、程序是否被验证器拒绝
sudo bpftool prog list
sudo bpftool prog show id 12
sudo bpftool map dump id 3
```

验证器拒绝时的报错信息很关键：`invalid access to map value`、`R1 unbounded memory access`、`back-edge` 这类提示分别对应越界、未校验边界、循环限制（旧内核不允许循环，5.3 之后有界循环才被支持）。

从工具形态看，这条路线上有三个层次：`perf` 是内置的性能计数器与采样设施，不需要写代码；`bpftrace` 是单文件脚本，适合临时排查和写进 runbook；`bcc` 和 libbpf 是完整程序，适合做成常驻的监控 agent。选型时按"这次问题要查多久"来定：一次性的排查用 bpftrace 几分钟就能写完，要上线跑的用 libbpf 写的程序更可控，因为它的依赖更少、可以静态编译，不依赖 Python 运行时和内核头文件。

## 工程取舍与常见坑

- **开销不等于零**。每次触发都要执行字节码、写 map，高频事件（比如每次 `sched_switch`）在 10 万 QPS 下累加的开销很可观。做法是先用 `count()` 粗统计，确认瓶颈后再采样。
- **map 会泄漏内存**。`BPF_HASH` 的 key 如果是 pid，进程退出后不会自动删除，长期运行会把 map 撑满。要么设 `BPF_HASH(..., max_entries)`，要么在 `sched_process_exit` 时清理。
- **字符串拷贝用 `bpf_probe_read_kernel_str` / `bpf_probe_read_user_str`**。老内核里这两个合并成 `bpf_probe_read_str`，4.x 之后拆分，写脚本时要注意版本。
- **verifier 的复杂度是指数级的**。程序太大（指令数超过 100 万是硬上限，但实际几百条就可能超时）会被拒绝，报 `BPF program is too large`。拆分逻辑或改用 tail call。
- **容器里的 eBPF**：需要 `--privileged` 或 `CAP_BPF` + `CAP_PERFMON`（内核 5.8 起把权限拆开了）。在容器里 `bpftool` 看不到宿主机的程序是正常的，需要共享 `bpf` 文件系统或挂载调试信息。
- **`bpftrace` 与 `bcc` 都需要内核头文件**（`linux-headers-$(uname -r)`）来编译 C 部分，纯 `bpftrace` 的 tracepoint 脚本除外。

> 一个实用判断：如果一个问题能用 `perf stat` 或 `perf record` 定位到函数级，就别上 eBPF；eBPF 的价值在于**把内核事件和应用上下文关联起来**（比如「这个 read 慢，是因为它触发了磁盘回写」），这类关联是 perf 给不了的。

## 参考资料

- BPF 与 XDP 参考指南：https://docs.kernel.org/bpf/（含 verifier、BTF、map 类型文档）
- 《BPF Performance Tools》（Brendan Gregg）· 第 1、2 章
- bpftrace 官方文档：https://github.com/bpftrace/bpftrace/blob/master/docs/reference_guide.md
- bcc 项目仓库与示例：https://github.com/iovisor/bcc
