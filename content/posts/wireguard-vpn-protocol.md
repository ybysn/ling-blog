---
title: WireGuard 协议：精简的 VPN 设计
slug: wireguard-vpn-protocol
date: 2026-10-20
description: WireGuard 把加密套件写死、把状态机压到最小，用 Noise 框架和 UDP 单端口换来 4000 行可审计代码与内核态性能。
category: 网络与协议
tags: [WireGuard, VPN, 加密隧道]
---

配置项越多，安全协议越容易出问题：只要存在更弱的选项，降级攻击就有空间，代码量大到难以审计也成了常态。WireGuard 反其道而行，算法不给选，密钥交换与对称加密直接写进协议，一次往返完成握手，全部实现只有四千行上下。这篇讲它如何在 UDP 单端口上跑起来、公钥怎样直接当身份用，也讲它在企业级场景里为什么力不从心。

## 设计哲学：把选择权收走

传统 VPN（IPsec、OpenVPN）的问题是**可配置项太多**：加密套件可选、DH 组可选、认证方式可选、模式可选。配置组合爆炸带来两个后果——代码量大、审计困难；弱配置流行、互操作出问题。

WireGuard 反着来：**不接受任何算法协商**。用哪个加密算法不是配置项，而是协议本身写死的：

| 用途 | 算法 |
|---|---|
| 密钥交换 | Curve25519 (X25519) |
| 对称加密 | ChaCha20-Poly1305 (AEAD) |
| 哈希 | BLAKE2s |
| 密钥派生 | HKDF (基于 BLAKE2s) |
| 抗拒绝服务 | Cookie / MAC1 机制 |

> 「不支持协商」在安全协议里是个优点。Downgrade 攻击的前提是「有更弱的选项可降级」，而 WireGuard 根本没有更弱的选项。代价是你无法在算法被攻破时换算法——需要换协议版本，但这个代价在密码学界认可的「足够强」的固定组合面前是可以接受的。

整个实现约 4000 行 C 代码（对比 OpenVPN 的十万行级、IPsec 的数十万行），这个体量让安全审计真正可行。而且它作为内核模块运行，不需要用户态和内核态之间来回拷贝数据包。

## 握手：基于 Noise 的 1-RTT

WireGuard 的握手基于 Noise_IKpsk2 模式，一次握手一个往返：

```text
发起方 (Initiator)                          响应方 (Responder)
  │── Handshake Initiation ─────────────────▶│
  │   ephemeral pubkey (32B)                 │
  │   static pubkey 加密后的时间戳与索引      │
  │   MAC1（用响应方公钥算，防 DoS）           │
  │   MAC2（Cookie，可选，防源地址伪造）       │
  │◀─ Handshake Response ────────────────────│
  │   ephemeral pubkey (32B)                 │
  │   加密后的空载荷（确认密钥派生）           │
  │── Transport Data (keepalive / 数据) ────▶│
```

握手完成后双方派生出一对对称密钥（发送密钥、接收密钥），之后的数据包用 ChaCha20-Poly1305 加密。关键的抗 DoS 设计是 MAC1/MAC2：

- **MAC1** 用响应方的静态公钥对握手包做哈希。攻击者不知道公钥（但公钥其实是公开的……），所以 MAC1 的作用是过滤掉「连公钥都不知道的扫描流量」，以及让无效包在昂贵运算前被丢弃；
- **MAC2** 是 cookie 机制：当响应方负载高时，要求发起方先完成一次基于源 IP 的 cookie 校验，防止伪造源 IP 的握手包耗尽 CPU。

握手每 2 分钟重新协商一次（`REKEY_AFTER_TIME = 120s`），或者每发送 2^60 个包、每接收 2^64 个包后强制重协商。空闲 10 秒后如果没数据，双方停发；有数据时再触发握手。

## 配置：公钥即身份

WireGuard 的配置极其简洁，因为它没有「用户」「证书」这些概念，**每个节点就是一个密钥对，公钥即身份**。

```ini
# /etc/wireguard/wg0.conf —— 服务端
[Interface]
Address = 10.10.0.1/24
ListenPort = 51820
PrivateKey = <server-private-key>
# 允许转发（服务端做网关时需要）
PostUp = sysctl -w net.ipv4.ip_forward=1
PostUp = iptables -A FORWARD -i %i -j ACCEPT
PostDown = iptables -D FORWARD -i %i -j ACCEPT

[Peer]
# 客户端 A
PublicKey = <clientA-public-key>
AllowedIPs = 10.10.0.2/32

[Peer]
# 客户端 B
PublicKey = <clientB-public-key>
AllowedIPs = 10.10.0.3/32
```

`AllowedIPs` 是 WireGuard 里最容易被误解的字段。它同时承担三个职责：

1. **路由**：出向数据包按 AllowedIPs 决定走哪个 peer；
2. **访问控制**：入向数据包只接受源地址在 AllowedIPs 内的；
3. **加密路由**：加密时按目标地址匹配 AllowedIPs。

所以服务端要给每个客户端写一个 `/32`，不能写 `0.0.0.0/0`，否则所有流量都会路由到那一个客户端，而其它客户端会被拒绝。

> 客户端的 `AllowedIPs = 0.0.0.0/0` 才是全隧道（所有流量走 VPN）；服务端的 AllowedIPs 必须精确到每个客户端的地址。同样的字段名，两端语义相反，这是新手最常见的困惑点。

```bash
# 起停与查看
wg-quick up wg0
wg show
wg show wg0 transfer          # 每对等体的收发字节
# 生成密钥（私钥和公钥）
wg genkey | tee privatekey | wg pubkey > publickey
# 从公钥算 PSK 用于额外一层后量子防护
wg genpsk
```

## 与 IPsec / OpenVPN 的对比

| 维度 | WireGuard | IPsec (IKEv2) | OpenVPN |
|---|---|---|---|
| 代码量 | 约 4000 行 | 数十万行 | 十万行级 |
| 运行位置 | 内核模块 | 内核 | 用户态 |
| 端口 | UDP 单端口（默认 51820） | UDP 500/4500 | UDP/TCP 可配 |
| 加密套件 | 固定 | 可协商 | 可协商 |
| 多线程 | 支持 | 支持 | 单线程模型（性能受限） |
| 密钥交换 | Noise IKpsk2 | IKEv2 | TLS |
| 客户端配置 | 一个配置文件 | 证书 + 配置 | 证书 + 配置 |
| 移动端漫游 | 天然支持（无状态） | 支持 | 需要重连 |

**「无状态」是 WireGuard 的一大优势**。IPsec 需要维护 SA（Security Association），连接断开后要清理状态；WireGuard 的每个数据包都自包含（加密的会话密钥索引 + 计数器），节点换 IP 后对方只要继续发包就能恢复，不需要重新握手。这让移动网络下的体验明显更好。

### 内核态带来的性能

WireGuard 在 Linux 上是内核模块（5.6 之后进主线），数据面不需要用户态拷贝。OpenVPN 的用户态实现要走 tun/tap 设备，每包两次上下文切换，在 10Gbps 链路上是明显瓶颈。

不过要注意：**Windows/macOS 上的 WireGuard 是用户态实现**（基于 wintun），性能不如 Linux 内核版。跨平台部署时要按最慢的那一端估算。

## 为什么它不适合做「企业级 VPN」

WireGuard 的精简也带来明确的边界，选型时要清楚：

**没有用户体系**。身份就是公钥，没有「用户名密码」、没有证书吊销列表。要管理上千个客户端，得自己在外面套一层——比如用 Ansible 生成配置、用数据库记录公钥与人的对应关系、用脚本把离职员工的公钥从 `[Peer]` 里删掉。WireGuard 本身不提供这些，它只负责隧道。

**没有动态地址分配**。IP 必须在配置里写死。如果想做「连上来自动分配一个 IP」，需要额外的组件（比如 wg-dynamic 项目，长期处于实验状态）。

**只能承载 IP**。它是三层隧道，不支持二层桥接。要做二层互通（比如广播、mDNS 跨网段）得用 GRETAP over WireGuard 之类的组合方案，复杂度立刻上去了。

**审计日志很弱**。协议设计上就没有「连接日志」的概念——握手是无状态的，节点之间没有会话概念。这对隐私是优点，对合规审计是缺点：你很难回答「谁在几点几分连过」。

> 这些「缺失」都是有意为之。WireGuard 的目标是**做一个好的加密隧道**，而不是一个 VPN 管理平台。企业级需求（用户认证、地址池、审计、策略）应该由上层系统解决，而不是塞进协议里——IPsec 和 OpenVPN 的复杂度，很大一部分就来自把这些需求塞进了协议。

## 常见坑

**AllowedIPs 配成 0.0.0.0/0 导致只有一台能连**：原因就是上面的三重语义，服务端不能写默认路由。

**NAT 后的服务端连不上**：WireGuard 要求至少一方有可达的公网地址和端口。双端都在 NAT 后面需要 UDP 打洞（hole punching），这要额外的信令服务，不是 WireGuard 本身的能力。

**MTU 设不对导致「小包通大包不通」**：WireGuard 封装开销是 60 字节（IPv4）或 80 字节（IPv6）。默认 MTU 1420 是给 IPv4 内层算的，如果内层是 IPv6 或链路上还有 PPPoE（额外 8 字节），就要下调到 1380 甚至更低。症状是 ping 通但网页打不开。

**只配了 `wg` 没配防火墙**：`wg-quick up` 的 `PostUp` 规则只在 up 时生效，如果 iptables 的规则被其它工具重刷，转发会失效。systemd 环境下建议用 `netfilter-persistent` 或 `nftables` 持久化。

**用 `wg show` 看不到 RTT**：WireGuard 没有 keepalive 之外的探测机制，也没有标准化的 RTT 测量。要测时延得在隧道内层跑 ping。`PersistentKeepalive = 25` 是给 NAT 保活用的（默认 25 秒发一次空包），不要用它来做健康检查。

## 参考资料

- WireGuard 官网与白皮书：https://www.wireguard.com/papers/wireguard.pdf
- Donenfeld, *WireGuard: Next Generation Kernel Network Tunnel*, NDSS 2017
- `man wg(8)` / `man wg-quick(8)`
- Noise Protocol Framework: https://noiseprotocol.org/
