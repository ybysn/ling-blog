---
title: DNSSEC、DoH 与 DoT：DNS 的安全化
slug: dnssec-and-doh
date: 2026-10-25
description: DNS 的明文与无认证是两个独立缺陷。DNSSEC 解决数据来源可信，DoH/DoT 解决传输被窃听，两者解决的问题并不重叠。
category: 网络与协议
tags: [DNS, DNSSEC, 加密]
---

不少人以为开了 DNSSEC 就等于加密了 DNS，或者以为用上 DoH 就不必再管签名验证。两种想法都错在把 DNS 的两个缺陷混成了一件事：响应可以被伪造，查询可以被旁观。这篇先把两者分开，再讲 DNSSEC 的信任链为何要逐区签名、否定回答为何比肯定回答难做，以及 DoH 在隐私收益之外带来的集中化争议，最后给出三种方案的组合方式与部署时的坑。

## DNS 的两个独立缺陷

把 DNS 的安全问题混在一起谈，是很多误解的来源。它其实有两个互不相同的缺陷：

1. **没有认证**：DNS 响应没有任何签名，任何中间人都能伪造一条「A 记录指向我的 IP」的应答。这是缓存投毒（cache poisoning）的基础。
2. **没有加密**：查询和响应都是明文 UDP，路径上的任何人都能看到你在查什么域名。这是隐私问题，也是流量分析的基础。

DNSSEC 解决第 1 个，DoH/DoT 解决第 2 个。**它们互不替代**：DoH 让你和递归解析器之间的链路加密了，但解析器返回给你的记录仍然可能是伪造的（如果解析器被投毒）；DNSSEC 让记录可验证，但查询内容依然暴露在明文里。

| 机制 | 解决什么 | 传输 | 谁做验证 | 部署难度 |
|---|---|---|---|---|
| DNSSEC | 记录真实性、完整性 | 不变（仍可 UDP 53） | 递归解析器或客户端 | 高，需逐区签名 |
| DoT (RFC 7858) | 查询隐私 | TLS over TCP 853 | 无 | 中 |
| DoH (RFC 8484) | 查询隐私、抗干扰 | HTTPS over 443 | 无 | 中，但集中化 |
| DoQ (RFC 9250) | 查询隐私、低时延 | QUIC 853 | 无 | 低，生态新 |

> DNSSEC 不加密。它只做签名验证，任何人仍然能看见你查了 `example.com`。把 DNSSEC 当成「加密 DNS」是常见误解，这两个目标在协议层是正交的。

## DNSSEC 的信任链

DNSSEC 用一条从根到叶的签名链来保证记录可信。链上的每个节点用自己的私钥签名下一层的 DNSKEY 的哈希（DS 记录）。

```text
根区 (.)  ── 自签名 DNSKEY，被信任锚（trust anchor）硬编码信任
   │  DS 记录：子区 DNSKEY 的哈希
   ▼
顶级域 (.com) ── 用自己的 DNSKEY 签 DS
   │  DS 记录
   ▼
权威区 (example.com) ── 用自己的 DNSKEY 签 A 记录（RRSIG）
   ▼
   A 记录 + RRSIG
```

关键的四种记录：

- **DNSKEY**：区自己的公钥。
- **DS**（Delegation Signer）：父区对子区 DNSKEY 的哈希摘要，是把信任从父传到子的桥。
- **RRSIG**：对某个 RRset 的签名。
- **NSEC / NSEC3**：证明「这个域名不存在」，支撑 NXDOMAIN 的可验证性。

### 否定回答为什么难

DNSSEC 最麻烦的部分不是签「有」，而是签「没有」。DNS 里「查不到」有两种：域名不存在（NXDOMAIN）和记录类型不存在（NODATA）。要防止攻击者伪造「查不到」来让客户端降级，必须能证明否定回答的真实性。

做法是把区内的域名按规范排序，用 NSEC 记录指向下一个存在的域名，从而**区间性地**证明「这中间没有任何域名」。问题是 NSEC 会泄露区内所有域名（可以走一遍链枚举出整个区），所以有了 NSEC3——用哈希代替明文域名，代价是增加了哈希计算和重放风险。

> 部署 DNSSEC 前要评估「区枚举」风险：如果你的区里有大量不该公开的内部主机名，NSEC 会让它们全部暴露；用 NSEC3 能缓解，但哈希可被离线穷举，弱口令式的内部域名依然会被猜出来。

## 验证命令

判断一个域是否真的部署了 DNSSEC，看 AD（Authenticated Data）标志位：

```bash
# +dnssec 请求记录，dig 会带上 DO 位
dig +dnssec example.com A
# 看是否有 AD 标志（说明解析器完成了验证）
dig example.com A | grep -o 'flags:.*'
# 直接查 DS 记录，确认父区有委托
dig DS example.com +short
# 拉取 DNSKEY 并校验指纹
dig DNSKEY example.com +short
# 用 delv 手工验证整条链
delv @8.8.8.8 example.com A +rtrace
```

`dig +dnssec` 输出里出现 `RRSIG` 和 `flags: ... ad` 才算真正验证通过。只有 RRSIG 没有 AD，说明你的解析器没做验证（很多本地 stub 解析器不做）。`delv` 比 `dig` 更彻底，它会从根开始逐级验证。

## DoH 的实现要点

DoH 就是把 DNS 报文塞进 HTTPS。RFC 8484 定义了两个方向：

- **GET**：把 DNS 报文用 base64url 编码后放进 `?dns=` 参数，适合可缓存的小查询。
- **POST**：把原始 DNS 报文作为 body，`Content-Type: application/dns-message`。

```bash
# GET 形式：先手工构造一个 A 查询报文，再 base64url 编码
# 最简单的办法是用 kdig（knot-dnsutils）直接跑
kdig -d @1.1.1.1 +https example.com
# curl 走 DoH 端点
curl -s -H 'accept: application/dns-message' \
  'https://cloudflare-dns.com/dns-query?dns=AAABAAABAAAAAAAAA3d3dwdleGFtcGxlA2NvbQAAAQAB' \
  --output - | xxd | head -5
# 看系统当前用的 DNS 与是否走了 DoT
resolvectl status
```

### DoH 的争议：隐私还是集中化

DoH 把 DNS 查询从「操作系统 → 本地解析器 → 权威」的分散路径，变成了「浏览器 → 某个大厂 DoH 端点」的集中路径。好处是查询内容不再被本地 ISP 窥探；坏处是：

1. **流量集中到少数端点**，隐私从 ISP 转移到 DNS 服务商，问题只是换了对象。
2. **企业内网的 DNS 策略失效**：公司靠 DNS 拦截恶意域名，浏览器自带 DoH 会绕过这个策略。所以很多企业选择在防火墙上禁掉 DoH 端点，或者用 DNS 层的 Canary 域名来识别。
3. **本地 hosts 与 split-horizon DNS 失效**：DoH 请求不经过系统 resolver，内网域名解析不到。

> 浏览器默认开 DoH 是一个产品决策，不是协议改进。运维视角下，它是「绕过本地策略」的通道。排查「为什么内网域名解析失败」时，先确认浏览器或系统的 DoH 开关。

## 三种方案怎么组合

工程上并不需要「选一个」，而是分层组合：

- **DoT / DoH 解决第一跳**：客户端到递归解析器之间的隐私。选 DoT 还是 DoH，看 853 端口是否被放行，以及是否愿意绕过系统解析器。
- **DNSSEC 解决记录本身**：从根到权威的签名链，与第一跳用什么传输无关。哪怕走的是明文 UDP 53，DNSSEC 依然能验证。
- **两者叠加**才是完整的：DoH 防窃听，DNSSEC 防伪造。只上 DoH 等于把「内容被看」的问题解决了，但「内容被改」的问题还在——攻击面从路径转移到了你信任的那个解析器上。

有一个常被忽略的细节：DoH 端点自己通常是**递归解析器**，它做的 DNSSEC 验证结果会通过 AD 位告诉你。如果它验证失败，会返回 SERVFAIL 而不是伪造数据——这算是一种间接的保护，但前提是你信任这个解析器。

## 常见坑

**签名过期导致整区不可解析**：DNSSEC 的 RRSIG 有有效期，忘记续签会让验证失败的解析器直接返回 SERVFAIL，表现为「域名解析不出来」而不是「解析到旧值」。监控必须覆盖 RRSIG 的剩余有效期。

**父区没加 DS，子区自己签了**：这种情况叫「孤岛」，子区的签名链断在父区，验证者无法确认 DNSKEY 的合法性。检查 `dig DS` 是否为空。

**UDP 报文过大被截断**：DNSSEC 记录让响应动辄超过 1232 字节，触发 TC 标志后回落到 TCP。如果防火墙禁了 TCP 53，就会表现为「解析时快时慢、偶发失败」。

**DoT 的 853 端口被封**：很多网络只放行 443，DoT 的 853 会被拦。这时 DoH 的 443 反而更可用，这也是 DoH 流行的一个现实原因。

## 参考资料

- RFC 4033 / 4034 / 4035 · DNS Security Introduction and Requirements、Resource Records for DNS Security、Protocol Modifications
- RFC 8484 · DNS Queries over HTTPS (DoH)
- RFC 7858 · Specification for DNS over Transport Layer Security (TLS)
- RFC 9250 · DNS over Dedicated QUIC Connections
