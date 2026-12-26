---
title: 数字证书与 CA 信任链
slug: tls-certificates-and-ca
date: 2026-10-22
description: 证书把「域名」和「公钥」绑在一起，CA 用签名担保这个绑定。信任链如何从根证书逐级下推，吊销和透明度日志又补了什么。
category: 网络与协议
tags: [TLS, 证书, PKI]
---

握手时对方递来一把公钥，你凭什么相信它属于那个域名？证书就是这份由 CA 签名担保的绑定声明，而信任要一层层验到预装在系统里的根证书。这篇讲清信任链的逐级下推、漏发中间证书为何只在部分客户端暴露、吊销机制为何始终不成功，以及透明度日志与免费签发带来的变化。

## 证书解决什么问题

TLS 握手时双方要用公钥密码协商会话密钥，但这里有个先有鸡还是先有蛋的问题：**我怎么知道这把公钥属于 example.com，而不是攻击者的**？

数字证书就是对这个问题的回答：一张由可信第三方签名的声明，内容是「域名 example.com 的公钥是这串字节，有效期到某日」。签名由 CA（Certificate Authority）的私钥产生，验证者用 CA 的公钥验证签名。

X.509 证书的关键字段：

| 字段 | 示例 | 作用 |
|---|---|---|
| Subject | `CN=example.com` | 证书主体（现代实践已弱化 CN） |
| Issuer | `CN=R3, O=Let's Encrypt` | 签发者 |
| Subject Public Key Info | `id-ecPublicKey` | 公钥及其算法 |
| Validity | `2024-01-01` ~ `2024-04-01` | 有效期 |
| SAN (2.5.29.17) | `DNS:example.com, DNS:www.example.com` | 实际生效的域名列表 |
| Key Usage | `digitalSignature, keyEncipherment` | 用途限制 |
| Basic Constraints | `CA:FALSE` | 是否是 CA 证书 |
| SCT | 透明度日志签名 | 证书已入 CT 日志的证明 |

> SAN 才是校验对象，CN 早已被废弃。RFC 6125 和浏览器的实现都只看 SAN。给新域名签证书时漏写 SAN（只填了 CN），浏览器会报 `ERR_CERT_COMMON_NAME_INVALID`，而 `openssl x509 -text` 看起来「有 CN，没问题」——这是最常见的证书配置错误。

## 信任链：从根到叶

浏览器和操作系统内置了一组**根证书**（root CA），它们是信任锚（trust anchor）。根证书用自签名（self-signed）表示信任起点——它的签名用自己的私钥验证自己，这个签名本身不提供安全性，安全性来自「这个根被预装在系统里」。

```text
[Root CA]  ISRG Root X1    （自签名，预装在系统信任库）
   │  用 Root 私钥签名
   ▼
[Intermediate CA]  R3      （中间证书，通常随 TLS 握手一起发送）
   │  用 R3 私钥签名
   ▼
[Leaf]  example.com        （服务器证书）
```

验证过程是反向的：从 leaf 开始，用 leaf 的 Issuer 找到中间证书，用中间证书的公钥验证 leaf 的签名；再用中间证书的 Issuer 找到根证书，验证中间证书的签名；最后确认根证书在信任库里。

为什么要引入中间证书？**根证书的私钥必须离线保管，绝不能天天拿出来签东西**。中间证书的私钥可以放在 HSM 里在线使用，即使泄露，CA 也能吊销中间证书而不必换根。这是「权限分级」的思路。

### 证书链不完整

服务端必须发送「leaf + 中间证书」，**不必也不能发根证书**（客户端本来就有）。如果漏发中间证书，会出现典型症状：

- 浏览器大多能正常工作（浏览器会尝试通过 AIA 字段补全链）；
- `curl` 直接失败，报 `unable to get local issuer certificate`；
- 移动端 App 大量失败。

排查方法：`openssl s_client -connect host:443 -showcerts` 看服务端到底发了几个证书。

```bash
# 看服务端发送的证书链（应至少 2 张）
openssl s_client -connect example.com:443 -showcerts </dev/null 2>/dev/null | grep -E 's:|i:'
# 验证整条链（-CAfile 指向中间证书文件）
openssl verify -CAfile chain.pem cert.pem
# 看证书细节与有效期
openssl x509 -in cert.pem -noout -text | grep -A2 'Validity'
# 看 SAN
openssl x509 -in cert.pem -noout -ext subjectAltName
```

> 「浏览器能打开」不等于「证书配好了」。浏览器会做 AIA 补全、会用缓存的中间证书，而 API 客户端、老旧移动端、Java 的 truststore 都不会。判断标准应该是 `openssl s_client` 的输出和 `curl` 是否成功，不是 Chrome 有没有绿锁。

## 校验项不止「域名对不对」

一次完整的证书校验，客户端至少要检查：

1. **签名链**能走到受信任的根；
2. **有效期**包含当前时间（注意证书有 notBefore 和 notAfter 两个边界）；
3. **SAN 匹配**目标域名（支持通配符 `*.example.com`，但只匹配一级子域）；
4. **Key Usage / Extended Key Usage** 允许 serverAuth；
5. **Basic Constraints** 标了 `CA:TRUE` 的证书才能签别的证书（否则任何人都能用一张普通证书去签任意域名）；
6. **吊销状态**（OCSP / CRL）；
7. **CT 日志**（Chrome 强制要求，证书必须在透明度日志里有记录）。

第 5 条是最容易被忽视的安全边界。历史上多次 CA 事故都源于「签了一张 CA:TRUE 的证书给别人」。

## 吊销：一个不成功的机制

证书出了问题（私钥泄露、域名不再归你）时要吊销。但吊销机制在实践中效果有限：

| 机制 | 原理 | 问题 |
|---|---|---|
| CRL | CA 发布被吊销证书列表，客户端下载 | 列表越来越大，下载有延迟 |
| OCSP | 客户端在线问 CA「这张证书吊销了吗」 | 增加 RTT，泄露用户访问的站点，CA 挂了就误判 |
| OCSP Stapling | 服务端替客户端取 OCSP 响应并随握手发送 | 缓解隐私与延迟，但需要配置 |
| OCSP Must-Staple | 证书里声明「必须 staple，否则拒绝」 | 部署率低 |
| 短有效期 | 不靠吊销，靠快速过期 | 事实上的主流方案 |

> 业界已经基本放弃「实时吊销」这条路。Let's Encrypt 把证书有效期压到 90 天并推动 ACME 自动续期，思路是：**缩短有效期比维护吊销列表更有效**。这也意味着运维必须做自动化续签，手工换证书在 90 天周期下不可持续。

## CT 与 Let's Encrypt 改变了什么

**Certificate Transparency**（RFC 6962）要求所有公开 CA 签发的证书都写入可公开审计的日志，浏览器只信任在 CT 日志里有 SCT 的证书。这让「CA 偷偷给某个域名签证书」变得可发现——域名所有者可以监控日志，发现自己没申请过的证书。

Let's Encrypt 用 ACME 协议（RFC 8555）把签发流程自动化：客户端证明自己控制了这个域名（HTTP-01 在 `/.well-known/acme-challenge/` 放一个文件，DNS-01 加一条 TXT 记录），然后拿到证书。这一步把「证书是买来的年度开销」变成「免费、自动、90 天一轮」。

```bash
# 用 certbot 申请（HTTP-01）
certbot certonly --webroot -w /var/www/html -d example.com -d www.example.com
# 续期并部署钩子
certbot renew --deploy-hook 'systemctl reload nginx'
# 检查续期定时器
systemctl list-timers | grep certbot
```

## 常见坑

**通配符证书不覆盖二级子域**：`*.example.com` 匹配 `a.example.com`，不匹配 `a.b.example.com`，也不匹配裸域 `example.com`（需要额外写）。很多人签了通配符就以为万事大吉，结果 `www` 或者多级子域挂了。

**系统时间不准**：证书校验依赖本地时间，容器或 IoT 设备时钟漂移会直接导致握手失败，报错却往往是「证书已过期」，看起来像服务端问题。

**自签证书与私有 CA**：内网用自签证书，必须在每台客户端上导入根证书；否则就只能关闭校验（等于没有安全）。用 `openssl` 自己搭一个私有 CA 是合理方案，但记得设 `CA:TRUE` 和正确的 keyUsage，别用 openssl 的默认配置凑合。

**SNI 与 IP 访问**：TLS 握手的 SNI 只带域名。用 IP 直接访问时 SNI 为空，服务端无法选择证书，容易命中默认证书导致域名不匹配。要么把 IP 加进 SAN，要么不要用 IP 访问。

## 参考资料

- RFC 5280 · Internet X.509 Public Key Infrastructure Certificate and CRL Profile
- RFC 8446 · The Transport Layer Security (TLS) Protocol Version 1.3
- RFC 6962 · Certificate Transparency
- RFC 8555 · Automatic Certificate Management Environment (ACME)
