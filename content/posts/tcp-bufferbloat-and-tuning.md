---
title: TCP 缓冲区、BDP 与 bufferbloat
slug: tcp-bufferbloat-and-tuning
date: 2026-10-17
description: 缓冲区太小丢吞吐，太大队列积压。用带宽时延积算清楚需要多少缓冲，再理解为什么把缓冲区调大反而让时延变糟。
category: 网络与协议
tags: [TCP, 性能优化, 缓冲]
---

带宽看起来够用，实测吞吐却只有预期的一小部分，问题常常出在「在途数据」装不下。带宽时延积就是算这笔账的工具。这篇从 BDP 讲到窗口缩放，再解释为什么把缓冲区一味调大反而让时延失控，以及 AQM 与调优该按什么顺序做。

## 一个连接能吃多少缓冲

带宽时延积（BDP, Bandwidth-Delay Product）回答的是「为了让链路跑满，在途需要多少数据」：

```text
BDP = 带宽 × RTT
例：1Gbps 链路，RTT 40ms
BDP = 1e9 bit/s × 0.04 s = 4e7 bit = 5 MB
```

也就是说，这条链路要跑满，必须有 5MB 的数据「在途」——已经发出但 ACK 还没回来。这 5MB 必须存在两个地方：发送端的发送缓冲区，以及接收端的接收缓冲区。**任意一侧的窗口小于 BDP，吞吐就会被限制**。

吞吐的上限可以用这个式子估算：

```text
吞吐 ≈ min(send_buf, recv_buf, cwnd) / RTT
```

RTT 40ms、缓冲区 128KB 时，吞吐上限 = 128KB / 0.04s ≈ 3.2MB/s ≈ 26Mbps。链路有 1Gbps，却只能跑 26Mbps——这就是「带宽有，吞吐上不去」的经典原因。

| 场景 | RTT | BDP（1Gbps） | 需要的缓冲区 |
|---|---|---|---|
| 同机房 | 0.2ms | 25KB | 几十 KB |
| 同城跨 AZ | 2ms | 250KB | 几百 KB |
| 跨省 | 20ms | 2.5MB | 几 MB |
| 跨洲 | 150ms | 18MB | 十几 MB |
| 卫星 | 600ms | 75MB | 几十 MB |

> 「RTT 越大，越需要大缓冲区」是很多人调优时反着理解的地方。直觉上远距离传输应该更保守，但物理上长肥管道（Long Fat Network）恰恰需要更大的窗口才能填满。RFC 7323 专门为这种场景定义了窗口缩放选项（Window Scale），因为 TCP 头的 16 位窗口字段最大只能表示 64KB。

## 窗口缩放与缓冲区大小

TCP 头部的窗口字段是 16 位，最大 65535 字节。这在 1981 年是合理的（当时链路只有几 Mbps），但在 BDP 以 MB 计的网络里完全不够。解决办法是**窗口缩放因子**：在三次握手时通过 `WS` 选项协商一个 2^n 的乘数，之后窗口字段的值要左移 n 位。

```text
TCP 头（20 字节固定部分）
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|          Source Port          |       Destination Port        |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                        Sequence Number                        |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                    Acknowledgment Number                      |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|  Data |           |C|E|U|A|P|R|S|F|                           |
| Offset|  Reserved |W|C|R|C|S|S|Y|I|            Window         |
|       |           |R|E|G|K|H|T|N|N|                           |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

Linux 上相关参数：

```bash
# 接收缓冲区自动调节（tcp_moderate_rcvbuf=1 时生效）
sysctl net.ipv4.tcp_rmem      # min default max（单位字节）
sysctl net.ipv4.tcp_wmem
# 例：4096 131072 6291456 表示默认 128KB，最大 6MB
# 自动调节开关
sysctl net.ipv4.tcp_moderate_rcvbuf
# 看单条连接实际用的窗口与缓冲
ss -tmi
```

`tcp_rmem` 的三个值分别是最小、默认、最大。自动调节会在这个范围内动态调整：内核根据接收速率估算 BDP，把缓冲区推到合适的值，但**永远不会超过 max**。所以「调大 max」通常不会带来副作用（因为按需增长），但「调大 default」会影响新连接初始窗口。

## bufferbloat：缓冲区过大的代价

缓冲区是「吸收突发」的，但队列的物理事实是：**队列里的包要排队，排队就是时延**。一个 8MB 的缓冲区在 1Gbps 链路上排满需要 64ms——如果它长期处于满的状态，所有经过这条链路的包都要多等 64ms，这就是 bufferbloat。

它的成因是 TCP 的拥塞控制对「缓冲」很敏感：CUBIC 靠丢包判断拥塞，只要不丢包就不减窗，于是窗口不断增长，直到把缓冲区填满才开始丢包。填满的那一刻，队列时延已经到顶了。

| 现象 | 缓冲区太小 | 缓冲区太大（bufferbloat） |
|---|---|---|
| 吞吐 | 上不去（窗口限制） | 能跑满 |
| 时延 | 低 | 高，且随负载线性上升 |
| 抖动 | 小 | 大 |
| 丢包 | 因为窗口不够而重传 | 队列满后的尾部丢包 |
| 典型场景 | 长距离、大 BDP | 家宽路由器、4G/5G、共享出口 |

> bufferbloat 的经典场景是**家庭路由器**：厂商为了「跑满带宽」把缓冲区做到几百 MB，结果下载一个大文件时，全家的视频通话都开始卡。这不是带宽不够，是队列太长。修法是换用 AQM（CoDel / fq_codel），而不是把缓冲区改小——改小会让吞吐掉下来。

### 用 AQM 而不是减小缓冲

正确做法是在瓶颈队列上跑主动队列管理（AQM）：

- **CoDel**（RFC 8289）：跟踪包在队列里停留的时间，超过阈值（默认 5ms）就主动丢弃/标记，从而给 TCP 发送「别排了」的信号；
- **fq_codel**：CoDel + 流队列公平调度，是 Linux 的默认 qdisc（很多发行版），对多流场景更友好；
- **PIE**：基于丢弃概率，对时延更平滑；
- **ECN**：不是 AQM，但配合 AQM 可以「标记而不是丢弃」，减少重传。

```bash
# 看当前 qdisc 与队列积压
tc -s qdisc show dev eth0
# 换 fq_codel（注意：只作用于该设备的出向）
tc qdisc replace dev eth0 root fq_codel
# 换 fq（BBR 的推荐搭配）
tc qdisc replace dev eth0 root fq
# 看队列的 backlog 与时延
tc -s qdisc show dev eth0 | grep -E 'backlog|dropped'
```

注意 `tc qdisc` 只作用于**出向**队列。入向的 bufferbloat 在 Linux 上很难处理，需要靠 `ingress` 的 qdisc + police 或者 `ifb` 设备做整形。家庭路由器上常见的「下载时上传卡」就是因为上行队列在路由器侧，而路由器不在你的控制范围内。

## 调优的正确顺序

不要一上来就改 `sysctl`。顺序应该是：

1. **先测 BDP**：`ping` 得到 RTT，`iperf3` 得到吞吐，相乘得到 BDP；
2. **看窗口是否够**：`ss -tmi` 看 `skmem` 的 `rcv`/`snd` 用量与窗口上限；
3. **确认瓶颈在哪一侧**：接收端窗口 vs 发送端 cwnd，谁小谁限速；
4. **调 max 而不是 default**：让自动调节有空间，但不改变初始行为；
5. **检查队列规则**：有没有 AQM，瓶颈队列的积压有多深；
6. **最后才考虑拥塞算法**：BBR 在长肥管道上收益大，但在浅队列上可能反效果。

```bash
# 完整的一次测量
ping -c 20 -i 0.2 目标IP | tail -2          # RTT
iperf3 -c 目标IP -t 10                      # 吞吐
ss -tmi 'dport = :5201'                     # 连接级缓冲使用情况
tc -s qdisc show dev eth0                   # 队列积压
```

## 缓冲区与内存的账

缓冲区不是免费的。一个 8MB 的接收缓冲区意味着内核要为每条连接预留最多 8MB 的内存，一万条连接就是 80GB。所以内核用 `tcp_mem` 给整机的 TCP 内存设了三个水位：

```bash
# 单位是页（4KB），三个值：low / pressure / max
sysctl net.ipv4.tcp_mem
# 例：188385 251181 376770 ≈ 736MB / 981MB / 1.4GB
# 超过 pressure 时内核开始收缩缓冲区，超过 max 时新连接会失败
```

这也解释了为什么「把 max 调到 64MB」这种建议很危险：单个长肥管道连接确实需要大缓冲区，但如果在同一台机器上还有上万个短连接，内存会被迅速吃满，触发 OOM 或连接失败。合理做法是**按业务区分**：给大文件传输的连接用 `SO_RCVBUF` 显式设置大缓冲区（受 `net.core.rmem_max` 约束），其余连接走自动调节。

另外，`ss -tmi` 里 `skmem:(r<allocated>,rb<limit>,...)` 这一行是排查的关键：`rb` 是缓冲区上限，`r` 是当前实际用量。如果 `r` 已经贴着 `rb`，说明这条连接被缓冲限制卡住了；如果 `r` 远小于 `rb`，瓶颈在别的窗口（cwnd 或接收窗口）。

## 常见坑

**把 `tcp_rmem` 调大导致内存耗尽**：每个连接的接收缓冲区可以增长到 max，如果并发连接数上万，理论内存占用是「连接数 × max」。实际受 `net.ipv4.tcp_mem` 三个阈值约束（页数单位），超过压力阈值时内核会收缩缓冲区。调大 `tcp_rmem` 前先看 `tcp_mem` 的上限。

**容器里的 sysctl 是隔离的**：`net.ipv4.tcp_rmem` 是每个网络命名空间的参数，容器里改只影响该容器，但 `net.core.rmem_max` 这类全局参数改不了（在容器里是只读或共享宿主机）。要做容器级调优得在 CNI 配置或 `docker run --sysctl` 里设置。

**只调发送端不调接收端**：吞吐是两侧窗口的较小值决定的。只调发送端 `tcp_wmem`，而接收端的 `tcp_rmem` 还是 128KB，结果还是被卡住。

**`net.core.rmem_max` 与 `tcp_rmem` 的关系**：应用用 `setsockopt(SO_RCVBUF)` 显式设置缓冲区时，受 `net.core.rmem_max` 限制；TCP 自动调节（`tcp_moderate_rcvbuf`）受 `tcp_rmem` 限制。两套限制互不相干，调错一个等于没调。

## 参考资料

- RFC 7323 · TCP Extensions for High Performance（窗口缩放、时间戳）
- RFC 8289 · Controlled Delay Active Queue Management (CoDel)
- RFC 8085 · UDP Usage Guidelines（BDP 与缓冲区估算的通用方法）
- Linux 内核文档 `Documentation/networking/ip-sysctl.rst`（tcp_rmem/tcp_wmem 说明）
