---
title: HTTPS 握手到底发生了什么：从 ClientHello 到应用数据
slug: tls-handshake
date: 2026-12-20
description: 拆解 TLS 1.2 与 TLS 1.3 的握手流程，解释对称/非对称加密、证书校验与密钥协商，并给出用 openssl 与 curl 观察握手的实操命令。
category: 网络与协议
tags: [HTTPS, TLS, 加密, 网络基础]
featured: true
seeAlso: [tls-certificates-and-ca, symmetric-asymmetric-crypto, http-versions, quic-protocol-details]
aliases: [HTTPS 握手, TLS 1.3, SSL 握手]
---

一条可能被监听的线路上，双方没有共享秘密，却要在几百毫秒里谈出会话密钥并确认对面身份。TLS 1.2 要花两个往返，1.3 把它压到一个，还把证书本身也加密了。这篇拆开每一条握手消息，讲密钥协商、前向安全与会话复用的代价，并用 openssl 与 curl 带你亲眼观察一次握手。

## 为什么需要握手

HTTPS 的目标有三个：**机密性**（别人看不懂）、**完整性**（内容没被改）、**身份认证**（对面确实是那个网站）。
难点在于：双方一开始没有任何共享秘密，却要在一条可能被监听的信道上建立共享密钥。TLS 握手解决的就是这个问题。

现代 TLS 的做法是分工：**非对称密码只用来解决「怎么安全地谈出一个密钥」和「证明你是谁」，真正的数据加密全部交给对称密码**。原因很直接——非对称运算比 AES 慢两三个数量级，拿它加密几 MB 的响应体不现实；而对称密钥的问题是分发，握手恰好就是分发过程。

## TLS 1.2：两次往返

```
Client                                Server
  │──── ClientHello (支持的套件、随机数) ──▶│
  │◀─── ServerHello (选定套件、随机数) ─────│
  │◀─── Certificate (证书链) ──────────────│
  │◀─── ServerHelloDone ───────────────────│
  │──── ClientKeyExchange (预主密钥) ──────▶│
  │──── ChangeCipherSpec + Finished ───────▶│
  │◀─── ChangeCipherSpec + Finished ────────│
  │◀═══════ 加密的应用数据 ════════════════▶│
```

要点：

1. **协商套件**：双方从客户端给出的候选列表里挑一组密钥交换、加密与哈希算法。
2. **证书校验**：客户端用系统内置的根证书验证服务器证书链，并核对域名是否匹配。
3. **密钥交换**：客户端生成预主密钥，用证书公钥加密后发给服务器；双方再用「两个随机数 + 预主密钥」派生出会话密钥。
4. **切换加密**：`Finished` 消息是第一条用新密钥加密的消息，用来验证握手本身没被篡改。

补充几个细节，知道这些才看得懂抓包：

- `ClientHello` 里的随机数是 32 字节，明文发送，作用是保证密钥的新鲜度——即使攻击者拿到预主密钥，也没法重放上一次握手的记录。
- `ServerHelloDone` 表示「我这边的第一轮发言结束了」。它的存在是为了让客户端能一次性把 `Certificate`、`ClientKeyExchange`、`CertificateVerify`（客户端证书场景）打包发出去，减少往返。
- `ChangeCipherSpec` 是独立于握手协议之外的一个单字节消息，意思是「接下来的记录用新密钥」。TLS 1.3 里它被保留下来纯粹为了兼容中间设备。
- 密钥派生用 PRF：`master secret = PRF(预主密钥, "master secret", 客户端随机数 + 服务端随机数)`，再用 master secret 和双方随机数切出会话密钥。这个设计的意义是把「密钥交换」和「密钥使用」解耦。

## TLS 1.3：一次往返

TLS 1.3 把密钥交换提前到 `ClientHello` 里（带上 `key_share` 扩展），服务器在第一条响应里就能算出密钥并开始发加密数据，所以是 **1-RTT**；如果之前连过，还能 **0-RTT** 重连。

同时砍掉了不安全的老算法：RSA 密钥交换、CBC 模式、SHA-1 都在 1.3 里被移除，只保留前向安全的（EC)DHE 方案。

1.3 的握手还有两个结构上的变化值得记：一是**证书本身也加密了**——1.2 里证书是明文发的，中间人能看到你在访问谁；1.3 里从 `ServerHello` 之后所有内容都受握手密钥保护，只有域名（SNI）和 `ClientHello` 里的扩展还露在外面。二是**消息被合并**，1.3 里没有 `ServerHelloDone`，服务端把 `EncryptedExtensions`、`Certificate`、`CertificateVerify`、`Finished` 连续发完，客户端不再需要等一个「我说完了」的信号。

| 对比项 | TLS 1.2 | TLS 1.3 |
|---|---|---|
| 握手往返 | 2-RTT | 1-RTT（会话复用可 0-RTT） |
| 密钥交换 | 支持 RSA / (EC)DHE | 仅 (EC)DHE |
| 加密算法 | 含 CBC 等 | 仅 AEAD（AES-GCM、ChaCha20-Poly1305） |
| 重协商 | 支持 | 移除，改为 KeyUpdate |
| 证书传输 | 明文 | 握手密钥加密 |
| 套件语义 | 一个套件含密钥交换 + 加密 + 哈希 | 套件只声明加密 + 哈希 |
| 压缩 | 支持（有 CRIME 风险） | 移除 |

最后一行解释一下套件名的变化：1.2 的 `TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256` 里，`ECDHE` 是密钥交换、`RSA` 是认证算法、`AES_128_GCM` 是加密、`SHA256` 是 PRF 哈希，全塞在一个名字里；1.3 的 `TLS_AES_128_GCM_SHA256` 只剩下 AEAD 算法和 HKDF 哈希，密钥交换通过 `key_share` 扩展单独协商，认证算法通过 `signature_algorithms` 扩展声明。所以读 1.3 的套件名时别去找 ECDHE。

## 证书链与信任锚

证书校验不是「检查一下密码对不对」，而是一条完整的推导链：

```
根 CA 证书（自签名，预置在操作系统/浏览器信任库里）
   └── 中间 CA 证书（被根 CA 签名）
          └── 叶子证书（example.com，被中间 CA 签名）
```

验证过程自下而上：用中间 CA 的公钥验叶子证书的签名 → 用根 CA 的公钥验中间 CA 的签名 → 根证书自己签自己，只要它在本地信任库里就通过。然后逐层检查有效期、`basicConstraints`（中间 CA 必须 `CA:TRUE`）、`keyUsage`、吊销状态（CRL / OCSP），最后核对域名。

域名核对看的是 **SAN（Subject Alternative Name）扩展**，不是 `CN`。现代浏览器早就不看 `CN` 了；通配符只允许出现在最左一级，`*.example.com` 能匹配 `a.example.com`，不能匹配 `a.b.example.com`，也不能匹配裸域 `example.com`。

服务器**必须把中间证书一起发**（`fullchain.pem`），因为客户端通常只内置根证书，没有中间证书就没法把链拼起来。这是「浏览器能打开、Java 客户端报错」的经典原因——浏览器会靠 AIA 扩展去自动补拉中间证书，很多非浏览器客户端不会。

## 前向安全是什么

如果服务器私钥将来泄露，历史流量会不会被解开？**RSA 密钥交换**的答案是不会被安全地解开——只要拿到私钥，抓包记录可以解出当时的预主密钥。
**（EC)DHE** 的答案是解不开：会话密钥由临时密钥对协商产生，用完即弃，私钥只用来签名证明身份。这就是前向安全（Forward Secrecy）。

判断自己站点有没有前向安全，最直接的办法是看实际协商出的套件里有没有 `ECDHE`：

```bash
openssl s_client -connect example.com:443 -servername example.com </dev/null 2>/dev/null \
  | grep -E 'Protocol|Cipher'
```

如果输出是 `TLS_AES_256_GCM_SHA384`（TLS 1.3），那就天然具备前向安全，因为 1.3 只允许 (EC)DHE；如果是 `ECDHE-RSA-AES256-GCM-SHA384`（TLS 1.2），也具备；出现 `AES256-GCM-SHA384`（前面没有 ECDHE）或 `AES256-SHA` 就要警惕了。

## 会话复用与 0-RTT 的代价

每次访问都做完整握手太贵，所以 TLS 提供了复用机制。1.2 时代有两条路，1.3 把它们统一成了 PSK（预共享密钥）：

| 机制 | 做法 | 特点 |
|---|---|---|
| 会话 ID（Session ID） | 服务端存会话状态，客户端只带一个 ID | 服务端要占内存，多机部署需共享 |
| 会话票据（Session Ticket） | 服务端把状态用票据密钥加密后交给客户端保存 | 服务端无状态，票据密钥要轮转 |
| PSK（1.3） | 用 `NewSessionTicket` 下发，后续握手走 `pre_shared_key` | 统一模型，可与 ECDHE 结合保持前向安全 |
| 0-RTT 早数据 | 客户端在第一个报文里就带上应用数据 | 省一个 RTT，但**可被重放** |

0-RTT 的那个问题必须记住：早数据的加密密钥完全由 PSK 派生，攻击者抓到一份 `ClientHello` + 早数据，就能原样重放。所以协议层面限制它只能用于**幂等**请求，比如 `GET`；像 `POST /pay` 这种放在 0-RTT 里，等于给重放攻击留门。Nginx 里用 `ssl_early_data on;` 打开后，后端需要自己看 `Early-Data: 1` 请求头来做防御（返回 425 Too Early 让客户端重试）。

## 实操：亲眼看一次握手

用 `openssl` 发起握手并打印证书链：

```bash
openssl s_client -connect example.com:443 -servername example.com -tls1_3 </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates
```

用 `curl` 观察各阶段耗时（DNS、TCP、TLS、首字节）：

```bash
curl -o /dev/null -sS -w \
'dns:%{time_namelookup}s tcp:%{time_connect}s tls:%{time_appconnect}s ttfb:%{time_starttransfer}s\n' \
https://example.com
```

检查证书链是否完整：

```bash
openssl s_client -connect example.com:443 -showcerts </dev/null 2>/dev/null | grep -E 's:|i:'
```

其他几条常用命令，逐条看协商出的协议版本与套件：

```bash
openssl s_client -connect example.com:443 -servername example.com </dev/null 2>/dev/null \
  | grep -E 'Protocol|Cipher|Verify return code'
```

列出本机支持的套件，排查「为什么降级到了 TLS 1.1」这类问题：

```bash
openssl ciphers -v 'DEFAULT' | head -20
```

只测握手、只看结论，确认是否被防火墙按 SNI 拦掉：

```bash
openssl s_client -connect example.com:443 -servername example.com -brief
```

用 curl 强制指定 TLS 版本，复现老客户端（或老中间设备）导致的失败：

```bash
curl --tlsv1.2 --tls-max 1.2 -sv https://example.com -o /dev/null
```

`time_appconnect - time_connect` 就是 TLS 握手的耗时。如果它常年稳定在 2 个 RTT 以上，说明握手没有复用，多半是会话票据没生效。

## 常见故障定位

- **证书链不完整**：浏览器能开，命令行工具（curl、Java 客户端）报错。原因是服务器只发了叶子证书，没发中间证书。
- **域名不匹配**：证书的 SAN 列表里没有当前域名。
- **握手失败但 ping 通**：多半是中间设备拦截或系统时间不对导致证书"未生效"。
- **HTTPS 页面里加载了 HTTP 资源**：混合内容（Mixed Content），浏览器会直接拦截。
- **握手报 `no shared cipher`**：客户端和服务端没有交集。常见于服务端只允许 TLS 1.3 套件而客户端是老系统，或服务端为了 PCI 合规禁用了所有 CBC 套件，客户端却只支持 CBC。
- **报 `unable to get local issuer certificate`**：客户端本地缺根证书，或服务端漏发中间证书。用 `-CAfile` 指定根证书再试一次可以快速区分这两者。
- **偶发握手失败、重试就好**：优先怀疑系统时间漂移、SNI 与多域名证书配置错配、或者多台后端里有一台证书过期。

按下面顺序排查，能省掉大部分猜测。

第一步，看证书本身有没有过期、SAN 对不对：

```bash
echo | openssl s_client -connect example.com:443 -servername example.com 2>/dev/null \
  | openssl x509 -noout -dates -ext subjectAltName
```

第二步，看服务端到底发了哪几级证书：

```bash
openssl s_client -connect example.com:443 -servername example.com -showcerts </dev/null 2>/dev/null
```

第三步，探测服务端支持哪些协议版本（换成 `-tls1_2`、`-tls1_3` 逐个试）：

```bash
openssl s_client -connect example.com:443 -servername example.com -tls1_1 </dev/null 2>&1 | tail -5
```

第四步，确认问题在客户端还是在服务端——换一台机器、换一个工具再试一次：

```bash
curl -vI https://example.com
```

## 参考资料

- RFC 8446 · The Transport Layer Security (TLS) Protocol Version 1.3
- RFC 5246 · TLS 1.2
- MDN Web Docs：Transport Layer Security
- Let's Encrypt 文档：Chain of Trust
