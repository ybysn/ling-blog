---
title: TCP 三次握手与四次挥手：状态迁移图与时序图
slug: tcp-handshake-and-teardown
date: 2026-10-28
description: 为什么建立连接要三次、断开连接要四次？从 SYN、ACK、FIN 的序号变化出发，对照 TCP 状态机解释 TIME_WAIT、半关闭与常见异常。
category: 网络与协议
tags: [TCP, 网络基础, 网络协议]
seeAlso: [congestion-control, reliable-transfer-sliding-window, socket-programming, quic-protocol-details]
aliases: [三次握手, 四次挥手, TCP 状态机]
---

连接能建立、却卡在 CLOSE_WAIT 或者堆满 TIME_WAIT，这类故障的根子往往在握手与挥手的几个状态里。为什么建立要三步、断开要四步，答案藏在序号的变化与全双工的性质里。这篇对着状态机与抓包时序，讲清半关闭、2MSL 等待、以及各种异常连接的定位办法。

## 三次握手

```
客户端                                     服务端
  │──────── SYN, seq=x ───────────────────▶│  SYN_SENT → SYN_RCVD
  │◀─────── SYN+ACK, seq=y, ack=x+1 ───────│
  │──────── ACK, ack=y+1 ─────────────────▶│  ESTABLISHED
  │═══════════ 数据传输 ═══════════════════│
```

1. 客户端发 `SYN`，携带自己的初始序号 `x`；
2. 服务端回 `SYN + ACK`，携带自己的初始序号 `y`，并确认 `x+1`；
3. 客户端回 `ACK`，确认 `y+1`。

为什么 `ack` 是 `x+1` 而不是 `x`：`SYN` 这个标志位本身占一个序号。TCP 的序号空间里，`SYN` 和 `FIN` 都要各消耗一个序号，这样才能保证它们被可靠确认——对方回了 `ack=x+1`，就等于明确告诉你「你的 SYN 我收到了」。数据报文的 ACK 则表示「期望收到的下一个字节序号」。

### 为什么是三次，不是两次

两次握手只能确认「客户端能发、服务端能收」。服务端无法确认客户端能否收到自己的响应，也无法阻止**历史重复的 SYN** 造成无效连接。

三次握手让双方都确认了「我能发、我能收、你也能发、你也能收」，并交换了双方的初始序号。这是可靠传输的基础。

历史重复的 SYN 具体是怎么发生的：网络中滞留的旧 SYN 可能在连接早已结束后才到达服务端，服务端若两次握手就直接进入 `ESTABLISHED`，会白白维持一条永远不会被使用的连接，还占用接收缓冲；三次握手时，服务端发出的 `SYN+ACK` 得不到响应，这条半开连接最终会被超时回收。**初始序号（ISN）的选择也是安全考虑**：如果 ISN 是可预测的，攻击者就能伪造报文注入数据；现代实现用时钟加随机数生成 ISN，正是为了让人猜不到。

## 四次挥手

```
客户端（主动关闭）                        服务端（被动关闭）
  │──────── FIN, seq=u ───────────────────▶│  CLOSE_WAIT
  │◀─────── ACK, ack=u+1 ──────────────────│
  │◀─────── FIN, seq=v ────────────────────│  LAST_ACK
  │──────── ACK, ack=v+1 ─────────────────▶│  CLOSED
  │  TIME_WAIT (2MSL) → CLOSED             │
```

1. 主动方发 `FIN`，表示「我没有数据要发了」；
2. 被动方回 `ACK`，此时进入 `CLOSE_WAIT`——**还可以继续发数据**，这是「半关闭」状态；
3. 被动方数据发完后发自己的 `FIN`；
4. 主动方回 `ACK`，进入 `TIME_WAIT`。

### 为什么是四次

TCP 是全双工连接，两个方向要各自关闭。被动方收到 `FIN` 后可能还有数据没发完，所以 `ACK` 和 `FIN` 通常不能合并，需要分两次。

只有在一种情况下会被压成三次：被动方收到 `FIN` 时应用正好也调用了 `close()`，内核会把 `ACK` 和 `FIN` 合并在同一个报文里发出。抓包看到「三次挥手」不是异常，是巧合。

主动关闭方在发出最后一个 `ACK` 之后进入 `TIME_WAIT`，但注意：**主动关闭方是先进入 `FIN_WAIT_2` 等对方的 FIN**。如果对方迟迟不发，连接会一直停在 `FIN_WAIT_2`，这是应用层忘记 `close()` 的另一种表现，此时 `FIN_WAIT_2` 会积压，需要靠 `tcp_fin_timeout` 兜底回收。

## 关键状态

| 状态 | 出现在哪一方 | 含义 |
|---|---|---|
| `SYN_SENT` | 主动连接方 | 发了 SYN，等对方响应 |
| `SYN_RCVD` | 被动连接方 | 收到 SYN，发了 SYN+ACK，等 ACK |
| `ESTABLISHED` | 双方 | 连接已建立 |
| `FIN_WAIT_1` | 主动关闭方 | 发了 FIN，等 ACK |
| `FIN_WAIT_2` | 主动关闭方 | 收到 ACK，等对方 FIN |
| `CLOSE_WAIT` | 被动关闭方 | 收到 FIN，等待应用关闭连接 |
| `LAST_ACK` | 被动关闭方 | 发了 FIN，等最后 ACK |
| `TIME_WAIT` | 主动关闭方 | 等 2MSL 后彻底关闭 |
| `CLOSING` | 双方同时关闭 | 发了 FIN 却先收到对方的 FIN，罕见 |
| `CLOSED` | 双方 | 连接结束 |

用 `ss` 看连接落在哪个状态，比 `netstat` 快得多：

```bash
ss -ant state established
ss -ant state time-wait
ss -tanp | grep 8080
```

## TIME_WAIT 为什么存在

主动关闭方在 `TIME_WAIT` 状态要等 **2MSL**（最大报文段生存时间），原因有两个：

1. **确保最后的 ACK 能到达**：如果 ACK 丢失，对方会重发 FIN，还在 `TIME_WAIT` 就能重新回 ACK；
2. **让旧连接的延迟报文在网络中消失**，避免影响使用相同四元组的新连接。

Linux 上 MSL 在 `TIME_WAIT` 的计算里实际体现为 `tcp_fin_timeout` 之外的一个固定 60 秒（内核用 `TCP_TIMEWAIT_LEN = 60s`，而不是真的去算 2MSL），所以实际观察到的 `TIME_WAIT` 大约维持 60 秒。这个数字常被误解成「2MSL 就是 60 秒」，其实只是 Linux 的实现选择。

## 拥塞控制与握手的关系

握手结束后双方并不是立刻就能高速发送。慢启动决定了发送速率从 `initcwnd`（Linux 默认约 10 个 MSS）开始指数增长，直到碰到拥塞窗口上限。所以一个刚建立的连接，前几个 RTT 内吞吐是爬坡的：

| 机制 | 触发条件 | 动作 |
|---|---|---|
| 慢启动 | 连接新建、超时重传后 | 每个 RTT 拥塞窗口翻倍 |
| 拥塞避免 | 窗口超过 `ssthresh` | 每个 RTT 窗口线性加一 |
| 快速重传 | 收到 3 个重复 ACK | 立刻重传丢失报文，不等超时 |
| 快速恢复 | 快速重传之后 | 窗口减半而不是归 1，避免吞吐塌陷 |

这解释了一个常见现象：**新连接的首包慢、老连接很快**。因此 HTTP 客户端普遍用长连接池、HTTP/2 多路复用，把「新建连接」的次数压到最低。TCP 的 `SYN` 重传也是慢的——第一次超时 1 秒，之后指数退避，所以「连不上」的报错通常要等十几秒才出现，而不是立刻失败。

## 常见问题定位

**大量 `TIME_WAIT`**：主动关闭连接的一方才会出现。高并发短连接场景常见，可开启 `tcp_tw_reuse` 复用端口，或改用长连接（连接池）。

**大量 `CLOSE_WAIT`**：说明被动方收到 FIN 后**应用程序没有调用 close()**。这是代码问题（连接泄漏），检查连接是否正确释放，而不是调内核参数。

**`SYN_RCVD` 很多**：可能是 SYN Flood 攻击，或半连接队列溢出。可调整 `tcp_max_syn_backlog` 并开启 `tcp_syncookies`。

先按状态统计一遍，再决定动哪个参数：

```bash
ss -ant | awk 'NR>1 {print $1}' | sort | uniq -c | sort -rn
```

再看内核统计，能区分「正常波动」和「真的在丢包」：

```bash
netstat -s | grep -iE 'listen|overflow|retransmit|timewait'
```

关注这几个字段：`ListenOverflows` / `ListenDrops`（`netstat -s` 里对应「SYNs to LISTEN sockets dropped」那一行）说明全连接队列满了，需要调 `net.core.somaxconn` 和应用的 `backlog`；`segments retransmited` 高说明网络或对端有问题；`TCPTimeWaitOverflow` 说明 `TIME_WAIT` 套接字数量顶到了端口范围上限。这几个计数器在 `/proc/net/netstat` 的 `TcpExt:` 段里以两行对齐的形式出现（第一行是名字，第二行是值），要看具体数值直接用 `nstat -az` 过滤更省事：

```bash
nstat -az | grep -E 'ListenOverflows|ListenDrops|TCPTimeWaitOverflow'
```

`netstat -s` 给的是开机以来的累计值，看不出速率；想看增量就用 `nstat`，它默认只打印自上次执行以来有变化的计数器，配合 `watch` 反复跑即可：

```bash
watch -n 2 'nstat -z TcpExtListenDrops TcpExtListenOverflows TcpExtTCPTimeWaitOverflow'
```

一个典型的排查顺序是：

1. `ss -s` 看总量，确认是连接泄漏还是连接堆积；
2. `ss -tanp` 找到持有连接最多的进程；
3. 如果是 `CLOSE_WAIT`，去看那个进程的连接关闭逻辑有没有漏掉 `close()`；
4. 如果是 `TIME_WAIT` 集中在客户端侧，说明是短连接模型，改连接池比调内核更治本；
5. 只有确认端口不够用（`Cannot assign requested address` 报错），才考虑 `net.ipv4.ip_local_port_range` 扩容或 `tcp_tw_reuse`。

## 为什么不能只靠「连上了」判断服务可用

三次握手只证明内核接受了连接、队列还有空位，**并不代表应用能处理请求**。LISTEN 套接字由内核代为完成握手，即使进程已经卡死、线程池已满，握手照样成功——所以监控端口存活（TCP 探测）经常给出假阳性。真正的健康检查要走应用层协议：HTTP 的 `/healthz`、数据库的 `SELECT 1`、或者至少确认应用已经读完请求并给出响应。

这也解释了为什么「连接被拒绝」和「连接超时」含义完全不同：前者收到 RST，说明目标端口没有监听（或队列已满被拒），是应用或配置问题；后者完全没回应，说明网络路径不通或被防火墙 DROP，属于链路问题。

## 参考资料

- RFC 9293 · Transmission Control Protocol
- RFC 5681 · TCP Congestion Control
- 《TCP/IP 详解 卷 1》第 13 章
- man 手册：tcp(7)
