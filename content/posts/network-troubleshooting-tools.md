---
title: 网络排障：从 ping、mtr 到 tcpdump
slug: network-troubleshooting-tools
date: 2026-10-18
description: 排障不是乱试工具，而是按层次收敛。从链路到应用逐层排除，理解每个工具看的是哪一层、结论的边界在哪里。
category: 网络与协议
tags: [网络排障, tcpdump, mtr]
---

ping 不通就换 mtr，mtr 看不懂就上 tcpdump——工具换了一轮，结论还是没出来。有效的排障不是把命令挨个试一遍，而是先把链路切成几段，定位到某一段之后只在该段取证。这篇给出从网卡、路由、传输到应用与解析的排查顺序，讲清每个工具看的是哪一层，以及哪些读数（比如中间跳的丢包率）根本不能照着字面理解。

## 先建立层次模型

排障最忌讳「换个工具再试一次」。有效的做法是先把问题定位到某一层，再在该层取证。可以把链路拆成五段，每段问一个具体问题：

| 层次 | 问题 | 工具 |
|---|---|---|
| 物理/链路 | 网卡有没有收发、有没有丢包 | `ip -s link`、`ethtool -S` |
| 路由 | 包能不能到、走哪条路 | `ip route get`、`traceroute`、`mtr` |
| 传输 | 连接建立了吗、丢包重传多不多 | `ss -tin`、`netstat -s`、`nstat` |
| 应用 | 服务处理了吗、慢在哪 | 应用日志、`curl -w`、APM |
| DNS | 域名解析对不对 | `dig`、`resolvectl` |

> 顺序很重要：从下往上排查。如果链路层就在丢包，去调应用超时参数毫无意义。反过来，如果链路正常、TCP 重传为 0，那「慢」一定是应用层的问题，不该再怀疑网络。

## 第一层：链路与网卡

```bash
# 网卡统计：RX/TX 是否有 errors / dropped
ip -s link show eth0
# 网卡硬件级统计（驱动相关，字段名因驱动而异）
ethtool -S eth0 | grep -iE 'err|drop|discard|crc'
# 看协商速率和双工（100M 半双工是经典故障）
ethtool eth0 | grep -E 'Speed|Duplex|Link detected'
# 实时看包速率
sar -n DEV 1 5
```

`ip -s link` 里 RX dropped 在增长，要看是**环形缓冲区满**（`ethtool -g` 看 rx ring 大小）还是**软中断来不及处理**（看 `/proc/net/softnet_stat` 的第二列 dropped）。这两个原因的处理方式完全不同：前者要调 ring size，后者要调 `net.core.netdev_max_backlog` 或做 RSS/多队列优化。

半双工协商不匹配是老故障但仍在发生：一端 1000M full、另一端 100M half，表现为「能 ping 通但吞吐极低、丢包严重」。`ethtool` 一眼就能看出来。

## 第二层：路由与路径

```bash
# 内核会怎么走这个目的地（最直接的验证）
ip route get 8.8.8.8
# 逐跳追踪，TCP SYN 模式能绕过 ICMP 过滤
traceroute -T -p 443 8.8.8.8
# mtr 持续统计每一跳的丢包与时延
mtr -rwzc 20 8.8.8.8
# 查 ARP/邻居，确认下一跳 MAC 是否解析出来
ip neigh show
```

### mtr 的正确读法

`mtr` 的报告里最容易误读的是**中间跳的丢包率**。如果第 5 跳丢 20%，但第 6 跳及之后丢 0%，那不是链路问题——是第 5 跳的路由器对 ICMP 限速（control-plane policing）。**判断标准是：只有从某一跳开始丢包率持续存在并延续到最后一跳，才是真实丢包**。

```bash
# 输出报告格式，适合贴到工单里
mtr -rwzc 100 -P 443 目标IP
# 参数含义：-r 报告模式 -w 宽输出 -z 显示 AS 号
#           -c 100 发 100 个探测 -P 443 用 TCP 443 探测
```

用 `-P 443`（TCP 模式）而不是默认 ICMP，是因为很多网络过滤 ICMP，ICMP 丢包不等于业务丢包。TCP 模式能测出真实的业务路径。

> 如果 `mtr` 显示「某一跳开始持续丢包」，还要区分是**这条路径真的丢包**还是**对端的限速**。方法是在两端同时跑 `mtr` 做反向对比：单向丢包常见于链路拥塞或 QoS 策略，双向对称丢包更像物理问题。

## 第三层：TCP 连接状态

```bash
# 看单条连接的详细信息：RTT、cwnd、重传、拥塞算法
ss -tin 'dport = :443'
# 按状态统计连接数
ss -s
ss -ant | awk 'NR>1 {print $1}' | sort | uniq -c | sort -rn
# 全局 TCP 计数器（累计值）
nstat -az | grep -iE 'retrans|lost|overflow|drop'
# 速率视角（每 2 秒看增量）
watch -n 2 'nstat -z TcpRetransSegs TcpExtTCPLostRetransmit TcpExtListenDrops'
```

`ss -tin` 的输出里几个关键字段：

- `rtt`：平滑后的 RTT，以及 `rttvar`（抖动）；
- `cwnd`：拥塞窗口，反映发送速率上限；
- `retrans`：这条连接的重传次数；
- `bytes_acked` / `bytes_received`：实际吞吐；
- `unacked`：在途未确认的包数，接近 cwnd 说明在正常传输。

如果 `retrans` 占比超过 1%，就该怀疑丢包；如果 `cwnd` 长期很小而 RTT 正常，可能是被非拥塞丢包打击（换 BBR 有效）；如果 `rtt` 持续升高并伴随 `cwnd` 顶格，是缓冲区堆积（bufferbloat）。

## 第四层：抓包

`tcpdump` 是最后的取证工具，也是信息量最大的。关键在于**过滤表达式写对**，否则抓一堆无用数据。

```bash
# 只抓某个主机与端口的往返
tcpdump -i eth0 -nn 'host 10.0.0.5 and port 443' -c 100
# 抓 SYN 包（看连接是否被拒绝或没回应）
tcpdump -i eth0 -nn 'tcp[tcpflags] & (tcp-syn|tcp-ack) != 0' -c 50
# 抓 RST（谁先断的连接）
tcpdump -i eth0 -nn 'tcp[tcpflags] & tcp-rst != 0'
# 抓重传（同一 seq 出现多次）
tcpdump -i eth0 -nn 'tcp port 443' -w cap.pcap
# 落盘后用 tshark 分析
tshark -r cap.pcap -q -z conv,tcp
```

几个抓包经验：

- **`-s 0`** 抓完整包（现代 tcpdump 默认已是 0，老版本要显式指定）；
- **`-w` 落盘再分析**，不要在终端里刷屏看；
- **抓包点选对**：`-i any` 会看到每个包两次（进和出），`-i eth0` 才是干净的；
- **SYN 发了但没有 SYN-ACK**：可能是中间防火墙 DROP（无响应）或对端没监听（回 RST）。两者要区分，RST 说明网络是通的。

> 「抓包看到重传」不等于「网络丢包」。抓包点如果在发送端，重传只能说明 ACK 没及时回来；要确认是链路丢包，必须在**两端同时抓包**并对比：发出端发了、接收端没收到，才是链路丢包。这是抓包分析最容易被误用的地方。

## DNS 与解析

```bash
# 递归查询，看完整应答
dig +trace example.com
# 指定 DNS 服务器（排除本地 resolver 的影响）
dig @8.8.8.8 example.com A
# 看耗时
dig example.com | grep -i 'query time'
# 系统层面的解析路径
resolvectl query example.com
```

DNS 问题的典型症状是「第一次慢、之后快」（缓存未命中）或「只有某些机器慢」（不同的 resolver 缓存不同）。如果 `dig @8.8.8.8` 快而系统解析慢，问题在本地 resolver 或 `/etc/nsswitch.conf` 的顺序（比如先查 DNS 再查 hosts 的配置差异）。

## 一个可复用的排障顺序

1. `ip -s link` 确认网卡无 errors/dropped；
2. `ip route get <目标>` 确认路由存在且走对了接口；
3. `mtr -P 443` 确认路径上没有持续丢包；
4. `ss -tin` 看目标连接的重传、RTT、cwnd；
5. `nstat` 看全局计数器是否有 ListenOverflows、RetransSegs 异常；
6. 如果以上都正常，问题在应用层——去看应用日志、线程栈、慢查询；
7. 只有需要证明「网络到底有没有丢包」时，才动用 `tcpdump` 两端抓包对比。

## 常见坑

**用 ping 判断服务可用**：ping 通只证明 IP 层可达，不代表端口开放、应用健康。ICMP 也经常被防火墙拦，ping 不通不代表网络不通。

**只看 `netstat -s` 的累计值**：累计值从开机算起，量级大不代表现在有问题。用 `nstat` 看增量。

**忽略 `ip -s link` 的 TX dropped**：TX dropped 通常是队列满（`tc -s qdisc show` 能看到 backlog）。这和网络无关，是本机发包速率超过网卡能力。

**在容器里排障**：容器的网络命名空间独立，宿主机上的 `ss`、`ip` 看不到容器内的连接。要用 `nsenter -t <pid> -n ss -tin`，或者 `docker exec` 进容器。抓包也要在对应的 netns 里抓。

**时间不同步导致日志对不上**：多机排查时如果时钟差几秒，抓包时间戳和应用日志就对不上。先用 `chronyc tracking` 确认时间同步。

## 参考资料

- `man` 手册：ss(8)、tcpdump(8)、mtr(8)、ethtool(8)
- 《TCP/IP 详解 卷 1》第 11-12 章（ICMP、traceroute 原理）
- Wireshark 官方文档：TCP 分析与重传检测
- RFC 1393 · Traceroute Using an IP Option（traceroute 的经典实现参考）
