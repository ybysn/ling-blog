---
title: Linux 排障命令清单：CPU、内存、磁盘、网络一次查清
slug: linux-troubleshooting
date: 2026-12-08
description: 一份按症状索引的 Linux 排障速查表。CPU 飙高怎么定位到线程、内存去哪了、磁盘满了怎么找大文件、网络不通按层排查，每条都给可直接复制的命令。
category: 操作系统
tags: [Linux, 排障, 命令行, 运维]
---

负载 20，CPU 却几乎空着——这种时候多数人已经在盯着 top 里的进程逐个排查了。排障的第一步其实不是找元凶，而是先把现象归到 CPU、内存、磁盘、网络、IO 中的某一类，再往下钻。按症状整理成一份清单，每条命令都能直接复制，末尾还有一页速查。

## 先看整体

```bash
uptime                 # 负载、运行时长
top                    # 实时进程视图（按 P 排 CPU，M 排内存）
free -h                # 内存与 swap
df -h                  # 各分区使用率
ss -lntp               # 监听中的端口与对应进程
```

排障原则：**先看现象属于哪一类（CPU / 内存 / 磁盘 / 网络 / IO），再往下钻**，不要一上来就 `ps aux` 翻半天。

这五条命令的作用是「分流」，不是「定位」。它们各自回答一个很粗的问题：机器是不是一直很忙、有没有进程在吃 CPU、内存是不是真的不够、磁盘是不是满了、服务有没有在监听。三十秒内跑完，基本就能把范围缩小到某一类资源，接下来再选对应的章节。跳过这一步直接盯着某个进程看，很容易在错误方向上花掉半小时。

还有一点经验：排障前先确认**时间线**——故障什么时候开始、之前有没有发布或定时任务、流量有没有变化。`uptime` 加上 `last`、`who`、`systemctl list-timers` 就能拼出大致轮廓，比无目的地翻日志高效。

## 负载与 CPU 的三条线

`uptime` 输出里的三个数字是 1 分钟、5 分钟、15 分钟的平均负载。它统计的不只是「正在用 CPU 的进程」，还包括**处于不可中断睡眠（D 状态）的进程**——典型场景就是等磁盘 IO。所以负载高不等于 CPU 高：负载 20 但 `top` 里 `%Cpu(s)` 的 `us` 只有 5%，那大概率是 IO 卡住了，而不是算力不够。

判断负载是否「高」，要除以逻辑核数：

```bash
nproc                                  # 逻辑核数
uptime                                 # 三个平均负载
```

比如 8 核机器负载 8 属于满载，负载 24 就是严重过载。三条线本身也有含义：1 分钟线反映瞬时压力，15 分钟线反映长期趋势。如果 1 分钟线高、15 分钟线低，说明是突发流量，已经在恢复；如果三条线都在缓慢上升，说明有东西在持续堆积，比如连接泄漏或者队列越积越长。

## CPU 飙高

```bash
top -H -p <PID>        # 找出该进程里最耗 CPU 的线程（TID）
printf '%x\n' <TID>    # 把线程号转成十六进制
jstack <PID> | grep -A 20 'nid=0x<hex>'   # Java 进程堆栈
```

常见原因：死循环、频繁 GC、正则回溯、日志疯狂刷盘。

先看 `top` 头部的分类占比，不同占比指向不同方向：

| 指标 | 含义 | 典型成因 |
|---|---|---|
| `us` | 用户态 CPU | 业务逻辑死循环、序列化、正则回溯 |
| `sy` | 内核态 CPU | 系统调用过多、上下文切换、软中断 |
| `wa` | 等待 IO | 磁盘慢、网络存储挂载异常 |
| `si` / `hi` | 软中断 / 硬中断 | 网卡包量过大、中断分布不均 |

`us` 高就往代码里找，`sy` 高往往不是代码「算得慢」而是「系统调用太频繁」，比如大量小文件读写、频繁 `mmap/munmap`、短连接狂建。这时候看上下文切换：

```bash
pidstat -u 1 5         # 每秒采样，观察 CPU 占用趋势
vmstat 1 5             # r 列（运行队列）持续大于核数说明 CPU 吃紧
pidstat -w 1 5         # 自愿 / 非自愿上下文切换
```

`vmstat` 的 `cs` 列是每秒上下文切换总数。`cs` 达到每秒数万而 `r` 列并不高时，说明切换频繁但没形成队列，典型的「调度开销大」而非「算力不够」。这时用 `pidstat -w` 区分：非自愿切换（`nvcswch/s`）高说明线程数远超核数、在抢 CPU；自愿切换（`cswch/s`）高则多是等锁或等 IO 主动让出。

如果 `top` 里看不出是哪个进程，用 `perf` 做函数级采样，比读代码猜快得多：

```bash
perf top -g                       # 全局热点函数
perf record -F 99 -p <PID> -g -- sleep 30
perf report                       # 事后分析调用栈
```

## 内存去哪了

```bash
free -h
ps aux --sort=-%mem | head -n 10   # 内存占用前十
smem -tk                            # 更准确地看 PSS 口径
```

注意 `free` 里的 `available` 才是真正可用的内存，`buff/cache` 是内核缓存，不是被吃掉了。

这几个字段容易混淆，理一下：

- `total`：物理内存总量。
- `used`：已被进程和内核占用的部分。
- `buff/cache`：页缓存和缓冲区。文件被读过就留在内存里加速后续读取，内存紧张时内核会自动回收，所以它**不是泄漏**。
- `available`：估算出的「不触发 swap 就能拿到的内存」，包含可回收的缓存。这个数字才决定要不要加内存。
- `swap used`：一旦开始用 swap，说明可用内存已经紧张过一次。

进程视角还有三种口径，差别很大：

| 口径 | 含义 | 注意 |
|---|---|---|
| VIRT / VmSize | 虚拟地址空间大小 | 包含未真正分配的映射，参考价值最低 |
| RES / VmRSS | 常驻物理内存 | 多进程共享的库会被重复计算 |
| PSS | 按共享比例折算后的占用 | `smem` 给出，最适合判断「谁真的占内存」 |

排查内存泄漏：

```bash
cat /proc/<PID>/status | grep -E 'VmRSS|VmSize'
```

持续增长且不回落，就要怀疑泄漏。更规范的做法是隔一段时间采样两次对比：

```bash
for i in 1 2 3; do
  grep VmRSS /proc/<PID>/status
  sleep 60
done
```

如果机器跑了容器或用了 systemd 的 `MemoryMax`，还要看是不是被 cgroup 限制了。这种情况下 `free` 显示内存充足，但进程照样被 OOM，因为限额是容器级别的：

```bash
cat /sys/fs/cgroup/memory.max           # cgroup v2
cat /sys/fs/cgroup/memory.current
dmesg -T | grep -i -E 'oom|killed process'
```

OOM 被杀掉的进程可以查：

```bash
dmesg -T | grep -i 'out of memory'
journalctl -k | grep -i oom
```

## 磁盘满了

```bash
df -h
du -xh --max-depth=1 / | sort -h | tail -n 10   # 逐层找大目录
```

`du` 里的 `-x` 很重要，它避免跨文件系统统计，否则挂载了网络存储或者 docker overlay 的时候会跑很久。

**df 满了但 du 看不到大文件**：通常是文件已被删除但仍被进程占用。

```bash
lsof +L1               # 列出已删除但仍被打开的文件
```

释放办法：重启占用它的进程，或者清空其句柄（`> /proc/<PID>/fd/<FD>`）。

另一个常见误判是 **inode 耗尽**。磁盘空间还剩很多，但创建文件报 `No space left on device`，这时候要看 inode：

```bash
df -i                  # 看 IUse% 是否 100%
```

inode 被打满的典型原因是某个目录下堆了海量小文件，比如 PHP session、未清理的临时文件、日志切分出来的碎片。定位方法：

```bash
find /var -xdev -type f | wc -l                                  # 文件总数
find /var -xdev -type f -printf '%h\n' | sort | uniq -c | sort -n | tail -n 10
# 上面这条统计「每个目录下有多少文件」，直接定位碎片目录
```

日志占空间：

```bash
journalctl --disk-usage
journalctl --vacuum-size=200M
```

`journalctl` 的清理只影响 systemd journal，其他日志要自己管。生产上建议用 `logrotate` 明确配置 `rotate`、`size`、`compress`、`maxage`，并在 `postrotate` 里让进程重新打开日志文件句柄——否则即使文件被切走，进程仍往旧 inode 里写，空间不会释放，这正是上面 `lsof +L1` 那类问题的来源。

## 网络不通

按 TCP/IP 自下而上排查：

```bash
ip addr                # 1. 本机网卡与 IP
ip route               # 2. 路由表
ping -c 3 223.5.5.5    # 3. 到公网的连通性
dig example.com +short # 4. DNS 解析
ss -lntp               # 5. 端口是否在监听
curl -v http://127.0.0.1:8080/   # 6. 本机能不能访问
```

这个顺序的价值在于每一步都能独立判定，不用猜。`ping` 通但 `curl` 不通，问题在应用或端口；`ping` 不通但域名能解析，问题在网络层；域名解析不出来，问题在 DNS 配置或上游。

排查占用端口的进程：

```bash
ss -lntp | grep :8080
lsof -i :8080
```

`ss` 比 `netstat` 快得多，因为它是直接从内核的 netlink 接口取数据，不遍历 `/proc`。几个常用组合：

```bash
ss -s                                   # 汇总：TCP 各状态计数
ss -tan state time-wait | wc -l         # TIME_WAIT 数量
ss -tnp state established               # 已建立连接及所属进程
ss -lnt 'sport = :80'                   # 只筛 80 端口监听
```

`TIME_WAIT` 数量飙高通常说明有大量短连接，属于客户端侧的问题；`SYN_RECV` 堆积则可能是半连接队列被打满，典型是 SYN Flood 或 `somaxconn` 太小。

抓包确认是否真的收到包：

```bash
tcpdump -i eth0 -nn port 443 -c 20
```

抓包时优先怀疑「包到底有没有到」。如果 `tcpdump` 一个包都看不到，那问题在防火墙、安全组或者路由，不用再往下看应用；如果看到 SYN 进来但没有 SYN-ACK 出去，说明本机没在监听或者被本地规则拦了。把结果落盘分析更稳：

```bash
tcpdump -i any -nn -s0 -w /tmp/traffic.pcap port 8080
```

连接跟踪表被打满也是个隐蔽故障，症状是丢包、连接超时但 `ip addr`、`ss` 都正常：

```bash
conntrack -S            # 看 insert_failed、drop 计数
dmesg | grep -i 'nf_conntrack: table full'
```

## IO 高

```bash
iostat -x 1 5          # %util 接近 100 说明磁盘饱和
iotop -o               # 按进程看 IO
```

`iostat -x` 的几个字段要一起看，单看 `%util` 容易误判：

| 字段 | 含义 | 判断 |
|---|---|---|
| `r/s`、`w/s` | 每秒读写次数 | 判断是 IOPS 瓶颈还是带宽瓶颈 |
| `rkB/s`、`wkB/s` | 每秒读写字节数 | 对比磁盘带宽上限 |
| `r_await`、`w_await` | 平均每次请求等待毫秒数 | 明显高于正常值说明排队 |
| `avgqu-sz` | 平均队列长度 | 持续 > 1 说明有排队 |
| `%util` | 设备忙的时间占比 | 对单队列设备敏感，对 NVMe 参考性下降 |

如果是 swap 狂转，优先解决内存问题，而不是加磁盘。`vmstat` 里的 `si`、`so` 两列持续非零就是 swap 在换页，此时 IO 高的根因在内存，加大磁盘带宽只是把症状推后。

## 常见坑与误判

- **把 `buff/cache` 当成内存泄漏**：只要 `available` 还够，就不用管。真想回收可以 `sync && echo 3 > /proc/sys/vm/drop_caches`，但生产上没必要，反而会让后续读变慢。
- **把负载高当成 CPU 不够**：先看 `wa` 和 `D` 状态进程数。`ps -eo state,pid,comm | awk '$1=="D"'` 能列出卡在 IO 上的进程。
- **只看平均值**：`top` 是快照，`vmstat 1`、`pidstat 1` 才是连续采样。一次性命令抓不到尖刺。
- **改完不验证**：调了 `sysctl` 或加了索引，都要用同样的采样命令对比前后数据，否则说不清有没有效果。
- **忘了权限**：`ss -p`、`lsof`、`iotop` 都需要 root 才能看到其他进程的信息，普通用户跑出来是空的，容易误判成「没有进程占用」。

## 一页速查

| 症状 | 首选命令 |
|---|---|
| CPU 高 | `top -H -p PID`、`pidstat` |
| 内存高 | `free -h`、`ps aux --sort=-%mem` |
| 磁盘满 | `df -h`、`du -xh`、`lsof +L1` |
| 端口不通 | `ss -lntp`、`curl -v`、`tcpdump` |
| IO 高 | `iostat -x`、`iotop` |
| 进程被杀 | `dmesg -T \| grep -i oom` |

## 参考资料

- man 手册：top、ps、ss、lsof、iostat
- Linux 内核文档：Documentation/admin-guide/mm
- Brendan Gregg：Linux Performance 工具图
