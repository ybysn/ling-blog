---
title: namespace 与 cgroup：容器隔离的两根支柱
slug: namespace-and-cgroup
date: 2026-10-20
description: 容器不是轻量虚拟机。命名空间决定看得见什么，cgroup 决定能用多少，并讲清隔离边界与常见坑。
category: 操作系统
tags: [namespace, cgroup, 容器]
seeAlso: [virtualization-containers, docker-image-layers, linux-permission-selinux, container-runtime-oci]
aliases: [Namespace, Cgroup, 容器隔离]
---

容器里 top 一下，看到的 PID 1、独立主机名和一张网卡，全是内核配合演出的一场戏——容器并没有自己的内核。真正撑起这场隔离的只有两根支柱：一套决定进程看得见什么，一套决定它能用多少。这篇数清各类命名空间的边界与例外，讲透 cgroup 的限额手段，也点出共享内核这个前提意味着哪些地方不该指望它来兜底。

## 容器到底是什么

先破除一个误解：容器不是虚拟化，它**没有**独立的内核。容器里跑的进程和宿主机上的进程一样，都是内核调度的普通任务，用的是同一个内核、同一套系统调用。所谓"隔离"，是内核在两处做了限制：

- **namespace**：让进程看到的资源视图不同——它以为自己有独立的 PID 空间、独立的主机名、独立的网络栈；
- **cgroup**：让进程的资源用量受控——它最多用 2 个核、1GB 内存，超了就被限流或杀掉。

前者管"看得见什么"，后者管"能用多少"。两者缺一不可：只有 namespace 的话，容器里的进程可以吃光整机内存；只有 cgroup 的话，容器里的进程能看见并 kill 掉宿主机的进程。

| 对比 | 虚拟机 | 容器 |
|---|---|---|
| 隔离边界 | 硬件虚拟化，独立内核 | 内核提供的 namespace + cgroup |
| 启动时间 | 秒级 | 毫秒级 |
| 镜像大小 | GB | 通常几十到几百 MB |
| 隔离强度 | 强（Hypervisor 边界） | 中（共享内核，内核漏洞即逃逸） |
| 密度 | 每机数十 | 每机数百上千 |

> 一个必须记住的结论：**容器共享宿主内核，所以内核本身不是隔离边界**。一个内核提权漏洞（比如 dirty pipe）可以穿透所有容器。安全敏感的场景要用 gVisor、Kata Containers 这类"带用户态内核"或"轻量虚拟机"的方案，代价是性能。

## 八种 namespace

Linux 目前有八种 namespace，`clone(2)` 和 `unshare(2)` 用 `CLONE_NEW*` 标志创建：

| 类型 | 标志 | 隔离的内容 | 最早版本 |
|---|---|---|---|
| Mount | `CLONE_NEWNS` | 挂载点树 | 2.4.19 |
| UTS | `CLONE_NEWUTS` | 主机名、域名 | 2.6.19 |
| IPC | `CLONE_NEWIPC` | SysV IPC、POSIX 消息队列 | 2.6.19 |
| PID | `CLONE_NEWPID` | 进程号（容器内 PID 1） | 2.6.24 |
| Network | `CLONE_NEWNET` | 网卡、路由表、iptables、端口空间 | 2.6.29 |
| User | `CLONE_NEWUSER` | 用户 ID 映射、capability | 3.8 |
| Cgroup | `CLONE_NEWCGROUP` | cgroup 根目录视图 | 4.6 |
| Time | `CLONE_NEWTIME` | `CLOCK_MONOTONIC`/`CLOCK_BOOTTIME` 的偏移 | 5.6 |

用 `ip netns` 手动玩一遍网络命名空间，是理解容器网络最快的方式：

```bash
# 创建两个网络命名空间，用 veth pair 连起来
sudo ip netns add ns1
sudo ip netns add ns2

sudo ip link add veth1 type veth peer name veth2
sudo ip link set veth1 netns ns1
sudo ip link set veth2 netns ns2

sudo ip netns exec ns1 ip addr add 10.0.0.1/24 dev veth1
sudo ip netns exec ns2 ip addr add 10.0.0.2/24 dev veth2
sudo ip netns exec ns1 ip link set veth1 up
sudo ip netns exec ns2 ip link set veth2 up

sudo ip netns exec ns1 ping -c 2 10.0.0.2

# 查看命名空间对应的 inode（容器运行时靠它做判断）
ls -l /proc/self/ns/net
sudo ip netns list
```

`ip netns exec` 的本质是 `setns(2)`：打开目标 namespace 的 `/proc/<pid>/ns/net`，切换进去再执行命令。Docker 的 `--net=container:xxx` 就是这个操作。

## 命名空间的边界与例外

namespace 的隔离并不彻底，有几处必须知道：

- **PID namespace 里看不见宿主机进程，但宿主机能看见容器里的**。容器内的 PID 1 在宿主机上有个普通 PID，`ps` 能看到它。
- **`/proc` 的隔离依赖挂载**：`CLONE_NEWPID` 只隔离 PID 号，`/proc` 还是要靠 mount namespace 重新挂一次，否则读到的是宿主机的进程列表。
- **内核日志 `dmesg` 默认不隔离**：容器里能读到宿主机内核日志，需要 `kernel.dmesg_restrict=1` 或独立的内核日志命名空间（`CLONE_NEWLOG` 目前还没进主线）。
- **`/sys` 和 `/proc/sys` 是全局的**：在容器里改 `net.ipv4.ip_forward` 会影响整机，除非该 sysctl 被 namespace 化（`net.*` 大部分被网络命名空间化了，但 `kernel.*` 基本没有）。
- **User namespace 是最强的隔离**：它允许非 root 用户在容器内是 root，映射到宿主机的普通 uid。代价是 uid 映射搞错会让文件权限看起来完全乱套。

## cgroup：资源控制

cgroup 的接口是文件系统。挂载点通常在 `/sys/fs/cgroup`，每个目录是一个 cgroup，目录下的文件就是控制接口：

```bash
# cgroup v2 的典型布局：一个目录 = 一个 cgroup
cat /proc/self/cgroup
# 0::/user.slice/user-1000.slice/session-1.scope

# 查看某个 cgroup 的内存限制与用量
cat /sys/fs/cgroup/system.slice/nginx.service/memory.max
cat /sys/fs/cgroup/system.slice/nginx.service/memory.current
cat /sys/fs/cgroup/system.slice/nginx.service/memory.stat | head

# 创建一个子 cgroup 并限制 CPU
sudo mkdir /sys/fs/cgroup/demo
echo "200000 100000" | sudo tee /sys/fs/cgroup/demo/cpu.max   # 2 个核
echo $$ | sudo tee /sys/fs/cgroup/demo/cgroup.procs            # 把当前进程放进去
```

`cpu.max` 的格式是"配额 周期"（微秒），`200000 100000` 表示每 100ms 周期内最多用 200ms CPU 时间，也就是 2 个核。内存的 `memory.max` 是硬限制，超了会触发 OOM killer；`memory.high` 是软限制，超了会先被节流。

| 控制器 | 主要文件 | 说明 |
|---|---|---|
| cpu | `cpu.max`、`cpu.weight` | 配额与权重（v1 的 `cpu.shares`） |
| memory | `memory.max`、`memory.high`、`memory.stat` | 硬/软限制与统计 |
| io | `io.max`、`io.weight` | 按设备限速（v1 的 `blkio`） |
| pids | `pids.max` | 限制进程数，防 fork 炸弹 |
| cpuset | `cpuset.cpus`、`cpuset.mems` | 绑定 CPU 与 NUMA 节点 |
| freezer | `cgroup.freeze` | 冻结整个组 |

> cgroup v1 与 v2 最大的区别是**层级结构**：v1 里每个控制器是一棵独立的树，进程可以同时属于多个树的不同节点，配置起来很容易互相矛盾；v2 强制**单一层级**，所有控制器共用一棵树，一个进程只属于一个节点。这让资源核算变得可推导，也是 systemd 默认启用 v2 的原因。

## 一个容器到底由哪些调用拼起来

把容器运行时做的事拆开，其实就是十几个系统调用的组合：`clone(CLONE_NEWPID | CLONE_NEWNS | CLONE_NEWNET | CLONE_NEWUTS | CLONE_NEWIPC)` 创建带命名空间的进程；在子进程里 `pivot_root` 切换根文件系统；把进程的 PID 写进新建的 cgroup 的 `cgroup.procs`；设置 `uid_map`/`gid_map` 做用户映射；最后 `execve` 启动容器里的程序。

理解了这一串，很多"容器里为什么不行"的问题就都有答案了：容器里没有 `/dev/kvm` 是因为设备节点没有挂进去；容器里 `top` 显示的 CPU 是宿主机的，因为 `/proc/stat` 不是命名空间化的；容器里时间跳变是因为共享内核时钟。这些问题不是 bug，而是隔离边界的自然结果。

## 常见坑

- **容器里的 `free` 显示的是宿主机的内存**：因为 `/proc/meminfo` 来自内核全局数据，不是 cgroup 的。要看容器限制用 `cat /sys/fs/cgroup/memory.max`。
- **`memory.max` 设得太小会 OOM**：JVM 容器里不设 `-XX:MaxRAMPercentage` 会按宿主机内存算堆大小，然后被 cgroup 杀掉。这也是 `-XX:+UseContainerSupport`（JDK 10+ 默认开）存在的原因。
- **CPU 限流导致延迟毛刺**：`cpu.max` 是周期性的配额，一个周期内用完了就要等到下一个周期，表现为 P99 延迟突然升高。`cpu.stat` 里的 `nr_throttled`、`throttled_usec` 能直接看到。
- **`pids.max` 默认不限制**：一个 fork 炸弹能拖垮整机，Kubernetes 里应该给每个 Pod 设 `pids.max`。
- **PID namespace 里的 PID 1 需要处理僵尸**：容器里的 1 号进程如果不 `wait` 子进程，僵尸会堆积。用 `tini` 或 `--init` 参数。
- **`unshare -r` 与 `--map-root-user`**：创建 user namespace 并把当前用户映射成 root，是 rootless 容器的基础。但它不会给你真正的 capability，很多操作仍然失败。
- **命名空间的创建需要权限**：`unshare` 创建网络命名空间需要 `CAP_SYS_ADMIN`，普通用户只能创建 user namespace，再由它派生其它命名空间。这是 rootless 容器的原理，也是它为什么必须先把用户映射做好。
- **挂载传播会影响宿主机**：`CLONE_NEWNS` 只隔离挂载点树，如果挂载的传播类型是 `shared`，容器里的挂载仍可能传播回宿主机。创建 mount namespace 后第一件事通常是 `mount --make-rprivate /`，把传播切断。

> 排查容器问题时，`ls -l /proc/<pid>/ns/` 能列出进程所属的每个 namespace 的 inode，两个进程的 inode 相同就说明共享同一个 namespace。这个判断比看配置文件可靠得多。

## 参考资料

- Linux man-pages：`namespaces(7)`、`user_namespaces(7)`、`pid_namespaces(7)`、`cgroups(7)`
- Linux 内核文档：`Documentation/admin-guide/cgroup-v2.rst`
- 《Linux 容器技术入门与实践》相关章节，或 `runc` 源码中的 `libcontainer`
- OCI Runtime Spec：https://github.com/opencontainers/runtime-spec

