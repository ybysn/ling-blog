---
title: 一次 DNS 查询走了多少步：递归、迭代与缓存
slug: dns-resolution
date: 2026-12-16
description: 从浏览器输入域名到拿到 IP，DNS 查询经过哪些环节？解析递归解析器与迭代查询的分工，讲清 TTL、记录类型与常见排查手段。
category: 网络与协议
tags: [DNS, 网络基础, 排障]
seeAlso: [dnssec-and-doh, nat-dhcp-icmp, cdn-and-p2p, network-troubleshooting-tools]
aliases: [DNS 解析, 域名解析]
---

在地址栏敲下域名、回车，到第一个字节落地，中间藏着好几道查表：浏览器自己的一份、操作系统的一份、hosts 文件，最后才是路由器或运营商给你的那台解析服务器，任何一道命中就不必再往外发问。真正走了网络的部分，靠递归解析器替你把活干完，它再去根、顶级域、权威服务器上一级一级地问。文章把整条链路逐段摊开，讲清记录类型、缓存时长这些参数如何在排障时决定你最终看到的结果，也顺手交代 dig 该往哪里敲。

## 查询全链路

浏览器输入 `blog.example.com` 后，通常按下面的顺序查找：

1. **浏览器缓存**（Chrome 的 `chrome://net-internals/#dns`）
2. **操作系统缓存**（Windows 的 DNS Client 服务 / Linux 的 nscd、systemd-resolved）
3. **hosts 文件**（`C:\Windows\System32\drivers\etc\hosts` 或 `/etc/hosts`）
4. **本地配置的 DNS 服务器**（家用路由器、运营商 DNS，或 223.5.5.5 / 8.8.8.8）

前三个都是命中即返回。真正走网络的是第 4 步：本机把查询发给**递归解析器**，由它代为完成后续所有工作。

这里有个容易忽略的点：浏览器自己的 DNS 缓存和系统的并不共享。你改了 hosts 之后系统层面已经生效，但 Chrome 里可能还留着旧值，得去 `chrome://net-internals/#dns` 点 Clear host cache。同理，Linux 上如果同时跑着 `systemd-resolved` 和 nscd，两个缓存都可能挡在前面。

## 递归 vs 迭代

```
[客户端] ──递归──▶ [递归解析器] ──迭代──▶ [根服务器]
                        │                 │ 返回 .com 顶级域地址
                        ├──迭代──▶ [.com TLD] ──▶ 返回 example.com 权威地址
                        └──迭代──▶ [权威服务器] ──▶ 返回最终 A 记录
```

- **递归查询**：客户端只说"帮我查到最终答案"，递归解析器负责把活干完。
- **迭代查询**：解析器逐级去问，每一级只告诉它"下一步该问谁"。

根服务器本身并不存具体域名的记录，只负责指路；全球共有 13 组根服务器地址（用 Anycast 部署到上千个节点）。

根返回的不是「`.com` 的地址」，而是一条 **NS 记录 + glue 记录**——`com. NS a.gtld-servers.net.` 配上 `a.gtld-servers.net. A 192.5.6.30`。glue 记录之所以要一起给，是因为这些 NS 域名本身也在被解析，不给 IP 就会陷入循环依赖。同理，`.com` 的 TLD 服务器返回 `example.com` 的 NS 和 glue，解析器这才拿到权威服务器的 IP 去问最终答案。

用 `dig +trace` 能把这条链路完整打出来，实际输出里你会看到三类东西：从根服务器拿到的 NS 列表、从 TLD 拿到的委托、从权威服务器拿到的最终记录。留意 `dig` 默认会随机挑一台根服务器开始，所以每次 trace 的路径可能略有差异。

## 常见记录类型

| 类型 | 含义 | 示例 |
|---|---|---|
| A | 域名 → IPv4 地址 | `example.com. 300 IN A 93.184.216.34` |
| AAAA | 域名 → IPv6 地址 | `example.com. 300 IN AAAA 2606:2800:...` |
| CNAME | 别名，指向另一个域名 | `www.example.com. IN CNAME example.com.` |
| MX | 邮件交换服务器 | `example.com. IN MX 10 mail.example.com.` |
| TXT | 任意文本，常用于验证与 SPF | `example.com. IN TXT "v=spf1 ..."` |
| NS | 该域名的权威服务器 | `example.com. IN NS ns1.example.com.` |
| CAA | 允许哪些 CA 为该域名签发证书 | `example.com. IN CAA 0 issue "letsencrypt.org"` |

再补两类排障时常用的：`SOA` 记录声明了该区的权威服务器、管理员邮箱和序列号，区文件每次变更序列号递增，主从同步就靠它；`PTR` 是反向记录，用来把 IP 查回域名，邮件服务器的反垃圾检查主要看它——很多收件方要求发信 IP 的 PTR 与 HELO 名一致。`SRV` 记录把「服务名 + 协议 + 域名」映射到主机和端口，常见的 `_xmpp._tcp.example.com`、`_ldap._tcp` 都是它。

查这些记录时 `dig` 的输出比 `+short` 有用得多，因为 `+short` 会把 TTL 和所属区名字都裁掉。看 TTL 就用：

```bash
dig example.com A +noall +answer
```

## TTL 与缓存

每条记录都带一个 TTL（秒），表示允许被缓存多久。递归解析器会缓存结果直到 TTL 过期。

实践建议：

- 迁移前**提前把 TTL 调小**（例如 60 秒），迁移完成后再调回；
- 记录改了但线上没生效，先确认本地和递归解析器的缓存；
- CDN 场景下 TTL 设短一些便于切换线路。

TTL 不是唯一决定因素，还有两条规则会打乱你的预期：一是**负缓存**，查询不存在的记录时，解析器会按 SOA 里的 `MINIMUM` 字段（配合 RFC 2308 的规则）缓存这个「不存在」的结果，所以刚加的新记录可能几分钟内仍然报 NXDOMAIN；二是**预取与缓存下限**，有些公共解析器会主动刷新热记录的缓存，也会给过短的 TTL 加一个下限（比如不低于 30 秒），把 TTL 设成 1 秒并不会让你秒级生效。

| 场景 | 建议 TTL | 理由 |
|---|---|---|
| 常规 A / AAAA 记录 | 300 - 3600 | 在变更灵活性和查询量之间折中 |
| 迁移前 24 小时 | 60 - 300 | 缩短缓存窗口，便于快速回滚 |
| CDN / 多活调度 | 30 - 120 | 线路切换要及时 |
| MX / TXT / CAA | 3600 以上 | 极少变更，稳定为主 |

## 排查命令

指定 DNS 服务器查询：

```bash
dig @223.5.5.5 example.com A +short
```

查看完整解析路径（从根开始逐级追踪）：

```bash
dig +trace example.com
```

查询 MX / TXT 等指定类型：

```bash
dig example.com MX +short
dig example.com TXT +short
```

Windows 下查看本地缓存：

```
ipconfig /displaydns
```

补充几条排障时真正好用的，第一条看 TTL 和完整应答，用来判断是缓存命中还是真去问了权威：

```bash
dig example.com A +noall +answer
```

第二条绕过本地缓存，直接问权威服务器（`+norecurse` 让它别替你做递归）：

```bash
dig @ns1.example.com example.com A +norecurse
```

第三条换一个公共解析器再问一次，确认是不是只有本机那份缓存过期了：

```bash
dig @8.8.8.8 example.com A +noall +answer
```

第四条清掉本地缓存，Linux 和 Windows 命令不同：

```bash
sudo systemd-resolve --flush-caches
ipconfig /flushdns
```

判断「改了没生效」的根因，看 `+noall +answer` 里的 TTL 就够了：如果 TTL 还是 3590 上下，说明你问的是缓存；如果 TTL 已经是 60，那就是权威记录本身已经更新，问题在别处（比如客户端缓存或 CDN 层）。

## DNS 报文长什么样

理解报文结构对读抓包很有帮助。一条 DNS 查询就是一个 UDP 包，格式相当朴素：

```
| 头部 12 字节 | 问题区（QNAME + QTYPE + QCLASS）| 应答区 | 权威区 | 附加区 |
```

头部里值得记的是这几个标志位：`QR` 区分查询和应答，`AA` 表示「这是权威应答」（直接问权威服务器时会置位），`RD` 是客户端要求递归，`RA` 表示解析器支持递归，`TC` 表示报文被截断。最后这个位很关键：UDP 应答超过 512 字节（EDNS0 之后可以更大）时会被截断并置 `TC`，客户端随后改用 TCP 重试。所以 DNS 既用 UDP 也用 TCP，平时看到的多是 UDP 53。

这也解释了为什么抓包时能看到「明明配了 A 记录却查不到」的怪事——中间设备丢弃了 UDP 53 的分片包，或者防火墙只放行了 UDP 没放行 TCP，导致大应答（比如带多条 MX、很长的 TXT）拿不全。

## 常见问题

**改了记录但只有部分用户生效**：各递归解析器的缓存到期时间不同，等 TTL 过去即可。

**CNAME 不能和其他记录共存**：同一个主机名上，CNAME 不能与 A / MX / TXT 等记录同时存在（DNSSEC 有例外），所以根域名一般直接用 A 记录，`www` 才用 CNAME。

**DNS 污染 / 劫持**：返回了明显错误的 IP。可通过加密 DNS（DoH / DoT）或换用可信解析器规避。

**解析慢但能通**：看解析器到权威服务器的可达性。如果解析器开了 DNSSEC 校验，而权威区配错签名，验证会超时并回退到 SERVFAIL，表现为「时快时慢」。临时验证方法是直接问权威服务器 `dig @ns1.example.com example.com`，绕过递归解析器看是否立刻返回。

**SERVFAIL 大面积出现**：常见原因是权威区的 NS 记录里挂了一台已经下线的服务器，解析器按顺序试探超时；也可能是 DNSSEC 签名过期。用 `dig +trace` 能看到卡在哪一级。

**内网域名解析不了**：容器和 systemd 环境下 `/etc/resolv.conf` 常被改写，`search` 域后缀会影响短域名的补全。用 `dig` 查询时显式带上完整域名和 `+search` / `+nosearch` 对比一下就清楚了。

## 明文、DoT 与 DoH

传统 DNS 走 UDP 53，全程明文，任何一跳都能看到你查了什么域名，也能把应答改掉。这是「DNS 污染」的根本原因，因为问题不在协议算错了，而在于应答没有完整性保护。

| 方式 | 端口 | 加密 | 特点 |
|---|---|---|---|
| 明文 DNS | UDP/TCP 53 | 无 | 兼容性最好，可被监听与篡改 |
| DoT | TCP 853 | TLS | 加密整条连接，企业网关容易识别并放行 |
| DoH | TCP 443 | TLS | 混在普通 HTTPS 流量里，不易被按端口拦截 |
| DoQ | UDP 853 | QUIC | 低延迟，部署还不普遍 |

三者解决的都是「传输层被偷看」，并不解决「解析器本身不可信」——加密 DNS 只是把信任对象从路径上所有中间设备收敛到了那一家解析服务商。要防篡改，真正的机制是 DNSSEC：它用签名保证应答来自该区的权威服务器且未被修改，但不提供保密性，查询内容依然明文可见。所以 DNSSEC 和 DoH 是互补关系，不是替代关系。

## 参考资料

- RFC 1034 / RFC 1035 · Domain Names
- RFC 8484 · DNS Queries over HTTPS (DoH)
- RFC 2308 · Negative Caching of DNS Queries
- IANA：Root Servers 列表
