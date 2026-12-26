---
title: 虚拟化与容器：namespace 与 cgroup
slug: virtualization-containers
date: 2026-08-01
description: 虚拟机虚拟硬件、容器隔离进程视图。讲清 VT-x/KVM 的 CPU 虚拟化、Docker 的 namespace 隔离与 cgroup 限额，并辨析两者边界与安全模型差异。
category: 操作系统
tags: [虚拟化, 容器, Linux]
---

同一台云主机上跑起来的实例，可能是整套虚拟硬件，也可能只是宿主机里几个被限制了视野的进程，用起来差不多，隔开的层次却完全不同。虚拟机虚拟硬件，容器隔离进程的视图，两者在隔离强度上的差距就落在这条分界上。这篇沿着 VT-x 与 KVM 的 CPU 虚拟化、namespace 的视图隐藏、cgroup 的资源限额三处展开，最后说清共享内核的安全边界在哪里，以及哪些坑最容易踩。

## 两类隔离：虚拟硬件 vs 隔离视图

「虚拟化」与「容器」经常被并排比较，但它们隔离的东西不一样：

- **虚拟机（VM）**：虚拟一套硬件，客户机有自己的内核。隔离边界是**硬件抽象层**，由 Hypervisor（KVM/Xen/Hyper-V）保证。
- **容器**：没有新内核，所有容器共享宿主内核。隔离边界是**内核给进程看到的视图**——用 namespace 隐藏别人的存在，用 cgroup 限制资源用量。

这个差异决定了几乎所有取舍：VM 隔离强（能跑不同内核、逃逸难度高）但重（GB 级内存、秒级启动）；容器轻（MB 级、毫秒级）但共享内核——**内核漏洞即全局漏洞**，安全模型天然弱一档。云厂商的裸金属容器、MicroVM（firecracker、Kata）就是在这条光谱上找中间点。

## CPU 虚拟化：VT-x 解决了什么

敏感指令（操作页表、读写特权寄存器）在用户态执行会异常。1998 年前的 x86 没有硬件虚拟化支持，VMware 只能做二进制翻译改写敏感指令。2005 年 Intel VT-x 引入 **root / non-root 模式**：客户机在 non-root 模式下可以「以为自己是内核」，执行敏感指令时 CPU 自动 **VM exit** 切回 root 模式的 Hypervisor，由它模拟后 **VM entry** 返回。

```bash
# 检查 CPU 是否支持虚拟化（输出非空即支持）
grep -cE 'vmx|svm' /proc/cpuinfo

# KVM 模块加载后出现设备节点
ls /dev/kvm
```

现代 VM 的完整栈是 QEMU（设备模拟：磁盘、网卡、显卡）+ KVM（CPU/内存虚拟化加速）。CPU 密集负载虚拟化开销只有百分之几，IO 密集则要看 virtio 半虚拟化设备——客户机知道自己在虚拟机里，直接走 virtio 队列传输，绕开「模拟真实硬件中断」的昂贵路径。

内存虚拟化用 **EPT（扩展页表）**：客户机的虚拟地址要经过「客户机页表 + 嵌套的物理→机器页表」两层翻译，EPT 让硬件一次完成。没有 EPT 的时代要靠影子页表软件模拟，是最大的性能瓶颈之一。

## namespace：隔离进程的视图

Linux 目前有八种 namespace（`lsns` 可见），每个进程各维度分别属于某个 namespace，`clone()` 时按 flag 创建或加入：

| namespace | 隔离对象 | flag | 典型作用 |
|---|---|---|---|
| pid | 进程编号空间 | CLONE_NEWPID | 容器内 PID 1 |
| net | 网卡、路由表、iptables、端口 | CLONE_NEWNET | 容器独立网络栈 |
| mnt | 挂载点视图 | CLONE_NEWNS | 容器根文件系统 |
| uts | 主机名 | CLONE_NEWUTS | 每容器独立 hostname |
| ipc | System V IPC、POSIX 消息队列 | CLONE_NEWIPC | 隔离共享内存 |
| user | UID/GID 映射 | CLONE_NEWUSER | 容器内 root ≠ 宿主 root |
| cgroup | cgroup 根视图 | CLONE_NEWCGROUP | 限制容器能看到的 cgroup 树 |
| time | boottime/monotonic 时钟 | CLONE_NEWTIME | 特殊场景调整时钟 |

**user namespace 是安全关键**：容器内 UID 0 映射到宿主的一个普通用户，容器内「root」对宿主资源没有任何特权。Docker 默认没开（历史原因与兼容性），开 `--userns-remap` 后镜像与卷权限都要跟着处理，这也是它推广慢的原因。

动手验证 pid 与 net namespace：

```bash
# 新建 pid+uts namespace 跑一个 shell
unshare --fork --pid --mount-proc --uts bash
# 在里面执行
ps aux            # 只能看到自己（PID 1 是 bash）
hostname container-box && hostname   # 不影响宿主主机名

# 对比容器的网络栈
docker run --rm alpine ip link    # 只有 lo + eth0
ip link                           # 宿主视角：veth 对、docker0 网桥

# 查看某进程属于哪些 namespace
ls -l /proc/$(pgrep -f myapp)/ns/
```

容器网络就是这个机制：内核为容器建一对 **veth** 虚拟网卡，一端在容器 netns 里（eth0），一端插在宿主网桥上，容器流量经网桥 NAT 出去。跨主机的容器网络（CNI 的 vxlan、calico）只是把这个「怎么连通」扩展到多机。

## cgroup：限制进程的资源

namespace 管「看得到什么」，cgroup 管「能用多少」。cgroup 把进程组织成树，树上挂资源控制器（subsystem）：cpu、memory、io、pids 等。

现代系统用 **cgroup v2**（统一层级）：

```bash
# 查看当前版本（1 为 v1，2 为 v2）
mount | grep cgroup
stat -fc %T /sys/fs/cgroup/

# 手工实验：把进程限制到 0.5 CPU、100MB 内存
mkdir /sys/fs/cgroup/test
echo 50000 100000 > /sys/fs/cgroup/test/cpu.max   # 50ms/100ms = 0.5 CPU
echo 100M       > /sys/fs/cgroup/test/memory.max
echo $$         > /sys/fs/cgroup/test/cgroup.procs
# 跑 busy loop，用 top 看 CPU 被压在 50%
```

**CPU 限额与 page replacement 一篇呼应**：cpu.max 是 bandwidth 机制，按周期发放配额，配额用完整个周期被冻结——这就是容器 P99 延迟抖动的常见来源（throttling）。`cpu.stat` 里的 `nr_throttled` 非零即中招，多核应用限 1.5 CPU 不如限 2 CPU 或干脆用 cpu.weight 弹性分配。

**内存限制的坑**：v2 的 memory.max 触发后默认 OOM kill 容器内进程。而内存统计包含 page cache——Java 应用读写大文件时 cache 计入配额，可能被误杀。Kubernetes 后来引入 working set 概念缓解，但理解「memory.current = RSS + page cache」依然是排查容器 OOM 的基本功。

**PID 限制**：pids.max 防止 fork 炸弹，默认值偏宽松，跑高并发测试的容器要主动调。

## 容器 = cgroup + namespace + 镜像

Docker 做的事拆开看并不神秘：

1. 用 **overlayfs**（联合挂载）把只读镜像层与可写层叠加，容器看起来有完整文件系统——所以镜像分层共享、启动不用复制（详见 docker-image-layers 一篇）；
2. `clone()` 时一次性创建全部 namespace；
3. 把容器进程放进预先建好的 cgroup；
4. 运行时（containerd/runc）在退出后负责清理。

验证「容器就是进程」：

```bash
# 在容器里跑一个 sleep，在宿主上找到它
docker run -d --name demo alpine sleep 3600
pgrep -f 'sleep 3600'            # 宿主能看到这个普通进程
cat /proc/$(pgrep -f 'sleep 3600')/cgroup   # 显示在哪个 cgroup 里
```

它没有 hypervisor、没有第二个内核，`ps` 里就是个普通进程。所谓「进入容器」（`docker exec`）只是拿到那个进程 namespace 的 fd，再 setns 进去。

## 安全边界：必须清醒的部分

容器隔离的强度依赖内核，几个事实要记住：

- **共享内核**：容器内触发内核漏洞（如曾经的 Dirty COW）即可逃逸。多租户、不可信代码，用 VM 或 Kata/gVisor 这类沙箱容器；
- **capabilities 依然很多**：容器默认虽去掉了大部分，但 `CAP_SYS_ADMIN` 等危险能力在 `--privileged` 下全数回归。生产禁用 `--privileged`，按白名单 `--cap-drop=ALL --cap-add=NET_BIND_SERVICE` 授予；
- **/proc、/sys 挂载泄露**：把宿主目录挂进容器等于放弃该维度的隔离；device cgroup 限制容器能访问的设备节点，但挂了宿主磁盘设备就是绕过；
- **seccomp 限制系统调用面**：默认 profile 拦截几十个高危调用，能显著缩小攻击面。看到「容器里 syscall 返回 EPERM 但宿主正常」，先查 seccomp。

反向的风险也存在：**容器内 PID 1 问题**。容器主进程是 PID 1，但普通镜像里的 bash/node 不处理信号转发与僵尸回收，导致容器「停不下来」、僵尸堆积。加 `--init`（跑 tini 做父进程）或让应用正确处理 SIGTERM，是容器化的基本功课。

## 常见坑

- **在容器里看 CPU 数**：`nproc` 默认看的是 cpuset/配额内的值，Java 老版本按宿主 128 核开 GC 线程直接打爆容器，务必用感知容器的 JDK（8u191+）或手工 `-XX:ActiveProcessorCount`。
- **cgroup v1 与 v2 混淆**：路径、语义都不同（v1 的 cpu.cfs_quota_us vs v2 的 cpu.max），抄监控脚本前先确认版本。systemd 的 `systemd-cgls` 在 v2 下更直观。
- **认为容器有独立内核**：容器内 `uname -r` 是宿主内核版本。要在容器里跑内核模块、调 sysctl（未 namespaced 的那些），只能上 VM。
- **ulimit 与 cgroup 是两套限制**：文件句柄走 ulimit（RLIMIT_NOFILE），内存走 cgroup。容器报 too many open files 时改 cgroup 没用。
- **namespace 隔离 ≠ 隐私安全**：容器能看到宿主的内核日志（/dev/kmsg）、CPU 型号，部分挂载点（/proc/mounts）也会泄露宿主信息。敏感多租户场景用 firecracker 级别的 MicroVM。

## 参考资料

- Operating Systems: Three Easy Pieces（OSTEP）· 第 24 章（Beyond Virtual Memory，虚拟化视角）
- Linux Kernel Documentation：admin-guide/cgroup-v2、userspace-api/namespaces
- Julia Evans：Container Networking（zine，namespace 与 veth 图示）
- man-pages：clone(2)、unshare(1)、cgroups(7)、capabilities(7)
