---
title: TCP 拥塞控制：慢启动、拥塞避免与 BBR
slug: congestion-control
date: 2026-07-26
description: 拥塞控制的四个阶段如何驱动拥塞窗口演变，从 Reno 到 CUBIC 再到 BBR 的思路转变，以及实用调参与观测手段。
category: 网络与协议
tags: [TCP, 拥塞控制, 计算机网络]
---

没有哪台路由器会通知发送方「我拥塞了」，TCP 只能从丢包和时延变化里推断网络状态，而推断错了的代价在历史上是吞吐从 Mbps 级崩到 bps 级。拥塞窗口就是这套推断的载体：它由发送方私有、对端看不见，却决定了每一秒能发出多少数据。这一篇讲清慢启动、拥塞避免、快速恢复与超时处理的四阶段动态，比较 Reno、CUBIC 与 BBR 三种思路的转变，并给出可用的观测与调参手段。读完能解释高丢包链路为何吞吐极差、家用路由为何把交互应用拖成幻灯片。

## 为什么需要拥塞控制

流量控制（rwnd）保护的是**接收方**，拥塞控制（cwnd）保护的是**网络**。互联网的悲剧在于：没有哪台路由器会告诉你「我拥塞了，慢点发」，发送方只能从丢包和时延变化里**推断**网络状态。历史上 1986 年 LBL 到 UC Berkeley 的链路吞吐从 32 Mbps 崩塌到 40 bps，即所谓拥塞崩溃（congestion collapse），直接催生了 Van Jacobson 1988 年提出的慢启动与拥塞避免算法。

发送速率的实际约束是两者取小：

```text
发送窗口 = min(rwnd, cwnd)
```

cwnd 完全是发送方私有的变量，网络里没有它的存在，对端也看不到——这一点理解了，很多现象（为什么两端看到的速率不一致）就清楚了。

## 四个阶段的动态

拥塞控制的核心是 cwnd 随时间演变的规则，四个阶段各有触发条件：

| 阶段 | 触发 | cwnd 变化 | 直觉 |
|---|---|---|---|
| 慢启动 | 连接建立 / 超时后 | 每个 RTT 翻倍（指数增长） | 探索可用带宽 |
| 拥塞避免 | cwnd ≥ ssthresh | 每个 RTT 加 1 MSS（线性） | 保守逼近容量 |
| 快速恢复 | 3 个重复 ACK | cwnd 减半后线性增长 | 小幅退让继续发 |
| 超时处理 | RTO 到期 | cwnd 重置为 1 MSS，重新慢启动 | 大幅退让保命 |

演变路径用一次典型连接走一遍。假设初始 cwnd = 10 MSS，ssthresh = 64 MSS：

```text
RTT 0-3： 慢启动 10 → 20 → 40 → 80（每轮确认全部到达即翻倍）
RTT 4：   cwnd(80) > ssthresh(64)，进入拥塞避免
RTT 4-10：线性增长 80 → 81 → ... → 86
RTT 11：  丢包，收到 3 个重复 ACK
          → ssthresh = cwnd/2 = 43，cwnd = 43，进入快速恢复
RTT 12-： 线性增长，直到再次丢包或结束
若某次发生超时（比重复 ACK 严重得多）：
          → ssthresh = cwnd/2，cwnd = 1，重新慢启动
```

两条降速路径的severity 不同是有意的：**3 个重复 ACK 说明网络还在送达大多数包**（丢了零星几个），温和处理；**超时意味着连 ACK 都回不来**，网络可能严重拥塞，重置到 1 是宁可错杀。这也解释了一个运维现象：高丢包链路上 TCP 吞吐极差（每次丢包 cwnd 折半甚至归一，永远爬不上去），而链路本身丢包率可能只有百分之几。

慢启动的「慢」是历史误称：它其实一点也不慢，是**指数增长**，叫慢只是相对于「上来就全速」的旧行为。慢启动结束的三种方式：cwnd 超过 ssthresh、发生丢包、或持续增长到对端 rwnd 限制。

## Reno 到 CUBIC：丢包驱动的问题

经典算法（Tahoe、Reno、NewReno）都把**丢包当拥塞信号**。这在有线网络是合理假设（丢包几乎都是队列溢出），但有两个系统性缺陷：

1. **浅缓冲高丢包链路误判**：无线网络丢包源于误码率，不拥塞也退速，白白浪费带宽；
2. **深缓冲下的-bufferbloat**：家用路由器的大缓冲排队几秒不丢包，CUBIC 一路填满缓冲，RTT 从 30ms 涨到 2000ms，交互应用卡成幻灯片。

CUBIC（Linux 默认，2006 年至今）的改进是窗口增长函数用三次曲线代替线性：减半后先快速增长接近旧值，接近时放缓，超过旧值再快速探索。它提高了高 BDP 链路的利用率，但**本质仍是丢包驱动**，上述两个缺陷一个都没解决。

BBR 的思路转变：不再等丢包，主动**测量**带宽与 RTT，直接把速率控制在最优点。网络的最优工作点叫 **Kleinrock 最优点**：BDP（带宽时延积）恰好填满管道而队列长度为零——吞吐最大且时延最小。CUBIC 类算法被迫冲过最优点、制造队列、丢包、再回落，永远在工作点右侧震荡；BBR 试图直接停在最优点上。

BBR 的实现要点：分别估计**最大带宽**（滑动窗口内每 RTT 的最大交付速率）和**最小 RTT**（滑动窗口内的最小值），发送速率 = 带宽 × RTT（即 BDP），配合 pacing（平滑发送而非突发）和周期性探测（每若干秒故意略升略降速率，确认当前估计仍有效）。它不依赖丢包，所以在有随机丢包的链路上表现远好于 CUBIC。

代价也有：BBR v1 对同链路的 CUBIC 流有压倒性竞争优势（不退让），对深缓冲的填充问题也只是缓解；BBRv2/v3 引入了丢包与 ECN 信号做退让，公平性改善但复杂度上升。

## 观察与调参

Linux 提供了完整的观测接口，先看默认算法和连接级状态：

```bash
# 当前默认拥塞控制算法
sysctl net.ipv4.tcp_congestion_control

# 可用算法列表
sysctl net.ipv4.tcp_available_congestion_control

# 单连接级视图（bbr 会显示 pacing_rate、bw 等额外字段）
ss -ti dst 203.0.113.5

# 拥塞事件统计
nstat -az | grep -iE 'timeout|collapse|slowstart'
```

切换算法（即时生效，需内核编译支持）。注意 bbr 模块需要先加载（`modprobe tcp_bbr`），且较老内核（4.9 之前）不含该实现：

```bash
# 临时全局切换
sudo sysctl -w net.ipv4.tcp_congestion_control=bbr

# 持久化要写入 sysctl 配置文件
echo 'net.ipv4.tcp_congestion_control=bbr' | sudo tee /etc/sysctl.d/99-bbr.conf

# 单连接指定（应用层 setsockopt，比全局改更精准）
setsockopt(fd, IPPROTO_TCP, TCP_CONGESTION, "bbr", 4);
```

几个实际场景的建议映射：

| 场景 | 推荐 | 理由 |
|---|---|---|
| 数据中心内网（RTT < 1ms） | dctcp / BBR | 深队列需 ECN 反馈，或低 RTT 下 BBR 响应快 |
| 跨洲公网传输 | BBR | 高 BDP + 随机丢包，CUBIC 震荡严重 |
| 家用宽带出口 | BBR / fq + CUBIC | bufferbloat 缓解 |
| 弱网（无线、卫星） | BBR | 误码丢包不再触发退速 |

BBR 要配 **fq qdisc**（公平队列）才能正确 pacing（较新内核 BBR 自带 pacing 逻辑，fq 仍有帮助）：

```bash
tc qdisc show dev eth0
```

## 常见误区

**「cwnd 限速等于带宽」**：cwnd 是字节数不是速率，速率 = cwnd / RTT。同样的 cwnd，RTT 翻倍则速率减半——这就是长 RTT 链路天然吃亏的原因（RTT 不公平性）。

**「调大缓冲一定好」**：接收缓冲 rmem/wmem 调大解决 BDP 受限（吞吐问题），但会加剧 bufferbloat（时延问题）。内核的自动调节（tcp_moderate_rcvbuf）通常已够，盲目调大反而害交互应用。

**「丢包率 0.x% 无所谓」**：对 CUBIC 不行。数学上稳态吞吐近似 `MSS/RTT × (1/√p) × 常数`，1% 丢包就能把速率砍一个数量级。这是 Mathis 公式，估算无线链路上「为什么这么慢」时很好用。

**「拥塞控制是 TCP 的事，与我无关」**：QUIC 有自己的一套（Reno 类 + 可选 BBR），HTTP/3 的默认实现通常默认启用 BBR 风格控制；gRPC、HTTP/2 的流控窗口过小也会卡住吞吐，那些窗口是应用层语义上的拥塞控制。

## 参考资料

- RFC 5681 · TCP Congestion Control
- RFC 9293 · Transmission Control Protocol
- Cardwell, Cheng, et al. (2016/2017) · BBR: Congestion-Based Congestion Control（ACM Queue）
- 《计算机网络：自顶向下方法（第 8 版）》第 3.7 节拥塞控制
