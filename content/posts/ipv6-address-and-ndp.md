---
title: IPv6 地址体系与邻居发现
slug: ipv6-address-and-ndp
date: 2026-10-24
description: IPv6 的 128 位地址如何分层、前缀长度与接口标识怎么配合，以及 NDP 为什么用组播和 ICMPv6 取代了 ARP 与广播。
category: 网络与协议
tags: [IPv6, NDP, 网络层]
---

拿到一段 IPv6 地址，最容易犯的错是照搬 IPv4 的子网直觉：这里的长度不是随手定的，前缀固定到 64 位才能做无状态自动配置。地址后半段的接口标识，则经历了从嵌 MAC 到随机、再到临时地址的演变，动机是别让一个永久标识跟着人到处跑。至于 ARP 与广播为何整体退场、邻居发现为什么改用组播和 ICMPv6，答案藏在协议对二层网络规模的假设里。

## 地址结构：前缀 + 接口标识

IPv6 地址 128 位，写作 8 组 16 位十六进制数，用冒号分隔。设计上刻意划成两段：

```text
2001:0db8:0000:0000:0000:0000:0000:0001
└──────── 网络前缀 64 位 ────────┘└─ 接口标识 64 位 ─┘
缩写规则：2001:db8::1
```

前 64 位是网络前缀（相当于 IPv4 的网络号），后 64 位是接口标识（IID）。这种固定 64 位的划分不是巧合：**SLAAC 依赖 64 位边界**，只有在 /64 上才能用 EUI-64 或随机数生成 IID。这也是为什么家宽分配的常见前缀就是 /56 或 /48，再切成 /64 分给各个 LAN。

| 地址类型 | 前缀 | 含义 | 相当于 IPv4 |
|---|---|---|---|
| 全局单播 GUA | 2000::/3 | 全球可路由 | 公网地址 |
| 唯一本地 ULA | fc00::/7 | 私有、不可公网路由 | 10.0.0.0/8 |
| 链路本地 | fe80::/10 | 只在同链路有效，自动配置 | 169.254.0.0/16 |
| 环回 | ::1/128 | 本机 | 127.0.0.1 |
| 未指定 | ::/128 | 未配置地址时使用 | 0.0.0.0 |
| 组播 | ff00::/8 | 一对多 | 224.0.0.0/4 |
| 文档示例 | 2001:db8::/32 | 写文档专用，不可路由 | 192.0.2.0/24 |

> IPv6 **取消了广播**。所有原本用广播表达的功能（ARP 请求、DHCP 发现、RA）都改用组播。这不只是省带宽，而是避免「一台设备发广播，整网所有设备都要处理」的开销——在万级设备的二层网络上，广播风暴是真实故障。

## 地址生成：从 EUI-64 到隐私地址

早期做法是 EUI-64：把 MAC 地址中间插入 `ff:fe`，第 7 位取反，拼出 64 位 IID。问题是 **MAC 地址会泄露设备身份**，用户从办公室走到咖啡厅，地址里的 MAC 一直不变，等于随身携带一个永久 ID。

RFC 4941（IPv6 隐私扩展）用随机数生成 IID，并定期更换；RFC 7217 提出按「前缀 + 网卡标识 + 计数器」生成**稳定但不可追踪**的 IID，好处是同一个网内的地址不变（方便做白名单），但跨网络无法关联到同一设备。RFC 8981 又引入了临时地址（temporary address）机制：出向连接用临时地址并轮换，服务端监听用稳定地址。

```bash
# 看地址、前缀与有效期
ip -6 addr show dev eth0
# 看默认路由与下一跳
ip -6 route show default
# 看内核是否启用隐私扩展（Linux）
sysctl net.ipv6.conf.eth0.use_tempaddr
# Windows 上查看（PowerShell）
Get-NetIPAddress -AddressFamily IPv6
```

### 前缀长度怎么算

IPv6 的前缀长度写法与 IPv4 一样，但**只应该出现在网络设备配置里**，普通主机地址应当以 /64 为边界。一个 /48 可以切出 65536 个 /64；一个 /56 可以切出 256 个 /64。运营商给家庭用户分配 /56 是当前比较主流的做法，因为够每个房间一个网段。

## NDP：用 ICMPv6 取代 ARP

IPv4 的 ARP 是独立协议（EtherType 0x0806），靠广播请求 MAC 地址。IPv6 把这套功能并进 ICMPv6，叫邻居发现协议（NDP），消息类型是 133 到 137：

| 类型 | 名称 | 作用 |
|---|---|---|
| 133 | Router Solicitation (RS) | 主机请求路由公告 |
| 134 | Router Advertisement (RA) | 路由器宣告前缀、跳数、M/O 标志 |
| 135 | Neighbor Solicitation (NS) | 请求某 IPv6 地址对应的 MAC |
| 136 | Neighbor Advertisement (NA) | 回应 MAC，或主动宣告 |
| 137 | Redirect | 告知有更好的下一跳 |

NS 不广播，而是发到**被请求节点的组播地址**（Solicited-Node Multicast Address）：`ff02::1:ff` + 目标地址后 24 位。这样只有地址后 24 位相同的设备才会处理这个包，避免了全链路广播。

```text
# 地址解析：NS 走组播，NA 单播回
主机 A                                        主机 B (2001:db8::2)
  │─ ICMPv6 NS  dst=ff02::1:ff00:2 ─────────────▶│
  │  "谁是 2001:db8::2？"                        │
  │◀─ ICMPv6 NA  dst=A ─────────────────────────│
  │  "是我，MAC 是 aa:bb:cc:dd:ee:ff"            │
```

> NDP 用 ICMPv6 的好处是：不需要新协议号、可以复用 ICMPv6 的类型字段、可以直接带选项（源链路层地址、MTU、前缀信息）。坏处是**它依赖 ICMPv6 不被过滤**。很多防火墙配置只放行 IPv4 的 ICMP，把 IPv6 的 ICMPv6 全拦掉，结果就是「IPv6 地址配上了但通不了」，因为 RA 和 NS 都被丢了。

## SLAAC：无状态自动配置

SLAAC（Stateless Address Autoconfiguration）让主机不需要 DHCP 服务器就能配出地址：

1. 主机发 RS 到 `ff02::2`（所有路由器组播地址）；
2. 路由器回 RA，里面带前缀、前缀长度、跳数上限、M/O 标志；
3. 主机用 RA 里的前缀 + 自己生成的 IID 组成地址；
4. 主机做重复地址检测（DAD）：把地址当作目标发 NS，若无响应则认为地址可用。

RA 里的两个标志决定要不要用 DHCPv6：

- **M（Managed）**：有状态配置，地址由 DHCPv6 分配；
- **O（Other）**：无状态配置，地址用 SLAAC，DNS 等其它参数从 DHCPv6 拿。

实际部署里，M 和 O 都设 0 表示纯 SLAAC，DNS 靠 RDNSS 选项（RFC 8106）在 RA 里携带。这也解释了一个现象：**IPv6 下没有「DHCP 选项 6 指定 DNS」的强绑定**，DNS 来源比 IPv4 多，排查「解析不到域名」时要先确认 RDNSS 或 DHCPv6 是否下发了 DNS。

## NDP 与 IPv4 的 ARP 对比

把两者的机制并排看，能更清楚 IPv6 的取舍：

| 对比项 | IPv4 ARP | IPv6 NDP |
|---|---|---|
| 载体 | 独立协议（EtherType 0x0806） | ICMPv6（Next Header 58） |
| 请求方式 | 广播到整个二层域 | 组播到 ff02::1:ffXX:XXXX |
| 谁能处理 | 链路上所有主机都要看 | 只有地址后 24 位匹配的设备 |
| 邻居缓存 | `arp` 表，`ip neigh` | `ip -6 neigh`，同一套 netlink 接口 |
| 安全扩展 | 无（ARP 欺骗） | SEND 规范存在但未部署 |
| 重复地址检测 | 免费 ARP（可选） | DAD 是协议强制流程 |

DAD 是 NDP 的一个正式步骤：主机把新地址当目标发 NS，如果有别的设备回 NA，说明地址冲突，这个地址不能使用（Linux 上会标记为 `dadfailed`）。在虚拟机克隆、容器镜像复用的场景里，DAD 失败很常见——两台机器用了同一个随机种子生成 IID。看 `ip -6 addr` 里带 `tentative` 或 `dadfailed` 标记就能确认。

另一个现实是：**NDP 本身也没有认证**，和 ARP 一样可以被伪造。SEND（RFC 3971）用证书给 NDP 加认证，但因为要 PKI 支撑，几乎没有部署。所以 IPv6 局域网里的中间人风险并不比 IPv4 小，只是攻击者要发的是 NS/NA 而不是 ARP 请求应答。交换机上的 RA Guard、DHCPv6 Guard、NDP 抑制（ND 抑制）是更现实的防线。

## 常见坑

**链路本地地址必须指定接口**：`ping6 fe80::1` 会失败，因为链路本地地址不带出接口就无法确定走哪个网卡。必须写 `ping -6 -I eth0 fe80::1` 或 `ping6 fe80::1%eth0`。

**双栈环境下的 Happy Eyeballs**：客户端同时解析 A 和 AAAA，会优先试 IPv6，但如果 IPv6 不通，必须快速回落到 IPv4（RFC 8305 建议的延迟是 250ms 左右）。如果回退做得慢，用户就会感觉「打开网站卡几秒」。

**ICMPv6 被过滤导致 PMTU 黑洞**：IPv6 不允许路由器分片，只能由源端分片。路径 MTU 发现靠 ICMPv6 的 Packet Too Big 消息，如果这个消息被防火墙拦掉，就会出现「小包通、大包不通」——连接建立成功，一传数据就卡住。这是 IPv6 环境下最典型的疑难故障，必须放行 ICMPv6 类型 2。

**地址太多，日志对不上**：一台主机可能有 3-5 个地址（链路本地、GUA、临时地址、ULA），日志里记哪个地址需要事先约定，否则审计和溯源会混乱。

## 参考资料

- RFC 8200 · Internet Protocol, Version 6 (IPv6) Specification
- RFC 4861 · Neighbor Discovery for IP version 6 (IPv6)
- RFC 4862 · IPv6 Stateless Address Autoconfiguration
- RFC 8981 · Temporary Address Extensions for Stateless Address Autoconfiguration in IPv6
