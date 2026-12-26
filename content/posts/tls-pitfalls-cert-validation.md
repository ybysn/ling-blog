---
title: TLS 客户端校验的常见漏洞
slug: tls-pitfalls-cert-validation
date: 2026-10-24
description: 握手成功不代表校验正确。关闭校验、信任任意证书、漏掉主机名校验，都会让 TLS 只剩加密没有身份。
category: 信息安全
tags: [TLS, 证书校验, 安全]
---

握手成功、浏览器显示小锁，并不等于对面就是你要连的服务器。只要关掉校验或漏掉主机名比对，中间人完全可以自己和你完成一次加密会话，流量看起来一样安全。这篇梳理关闭校验、信任任意证书、只查 CN 这几类错误，也给出开发环境与信任库的正确做法。

## 加密与身份是两件事

TLS 提供两个独立的保证：**传输加密**（中间人看不到内容）和**对端认证**（确认对面就是你要连的服务器）。很多人只关心前者，于是把证书校验一关，觉得「反正流量是加密的」。但如果不校验身份，中间人完全可以自己和你握手、自己和你加密——你看到的锁图标是假的，加密通道的另一端是攻击者。

所以 TLS 校验失败时**不应该有「忽略并继续」这个选项**。生产代码里出现 `verify=False`、`rejectUnauthorized: false`、`InsecureSkipVerify: true`，几乎都是历史遗留的调试代码没清理。

| 校验环节 | 检查什么 | 忽略后的后果 |
|---|---|---|
| 证书链 | 能否逐级验到受信根 | 任意自签证书被接受 |
| 有效期 | `notBefore` / `notAfter` | 过期证书长期可用 |
| 主机名 | 证书 SAN 是否匹配目标域名 | 一张证书可用于任意域名 |
| 用途 | `extendedKeyUsage` 是否含 serverAuth | 客户端证书被当作服务端证书 |
| 吊销 | OCSP / CRL 状态 | 私钥泄露后证书仍被信任 |

## 证书链校验在做什么

服务端发来的不是一张证书，而是一条链：站点证书、中间 CA，通常不含根 CA。客户端用本地信任库里的根证书去验中间 CA 的签名，再用中间 CA 的签名验证站点证书，逐级向上直到命中信任锚。每一步都要检查签名、有效期、基本约束（`basicConstraints` 的 `CA:TRUE`）、密钥用途和路径长度限制。

常见的实现错误有几类：

- **只验站点证书的签名**，不校验链完整性。有的自研代码拿到证书就检查 `subject` 字段，完全跳过签发者验证。
- **信任任意证书**。把 `verify` 设成永远返回成功，或者把自定义 CA 的校验回调写成空函数。这比不加密更糟，因为它给人以安全的错觉。
- **信任库过宽**。把一堆自签证书塞进系统信任库、把某个 CA 的所有子证书都加白，等于自建后门。系统信任库只应由操作系统或发行版的包管理维护。

> 信任库是安全边界，不是配置项。任何「临时加个证书让连通过」的操作，都应该走正式的证书签发流程，而不是改信任库。

## 主机名校验最容易漏

即便证书链完全合法，**还必须检查证书里的主机名和目标地址是否匹配**。如果漏掉这一步，任何一家公共 CA 签发的合法证书都能用来冒充你的站点：攻击者用自己域名申请一张真证书，再把它用在你的 IP 上，链校验照样通过。

主机名匹配的规则是：从 SAN（Subject Alternative Name）扩展里读 DNS 名称，逐项比对，支持最左标签的通配符（`*.example.com` 匹配 `a.example.com`，不匹配 `a.b.example.com`，也不匹配 `example.com`）。**CN 字段早已被弃用**，只查 CN 的实现会放过现代证书。

```python
import ssl
import socket

def fetch(host: str, port: int = 443) -> None:
    ctx = ssl.create_default_context()
    # create_default_context 已开启 CERT_REQUIRED 与 check_hostname
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.verify_mode = ssl.CERT_REQUIRED
    ctx.check_hostname = True
    with socket.create_connection((host, port), timeout=5) as sock:
        with ctx.wrap_socket(sock, server_hostname=host) as tls:
            # server_hostname 是触发 SNI 与主机名校验的关键参数
            print(tls.version(), tls.cipher()[0])
```

这里的 `server_hostname` 参数不可省。很多底层库在手动 wrap 时忘了传，结果既不发 SNI（多域名服务器可能返回错误证书），也不做主机名比对。

还有一个变体：**先解析 IP 再连接，用 IP 去校验**。如果证书是给域名签的，校验必然失败；如果为了方便而关闭校验，就退化成前面说的无身份状态。正确做法是保留原始主机名用于校验，仅用解析出的 IP 建连。

## 开发环境的正确做法

自签证书和内网 CA 是真实需求，但它们不该靠关闭校验解决。

- 内网自建 CA，用私有根签发内部服务证书，并把**根证书**装进信任库（不是装叶子证书）。
- 开发期用 `mkcert` 这类工具把本地根 CA 装入系统信任库，之后所有本地域名都能正常校验。
- 客户端代码支持通过环境变量指定 CA 路径（如 `SSL_CERT_FILE`、`REQUESTS_CA_BUNDLE`），而不是改代码。
- CI 里用固定的 CA 注入，测试环境与生产走同一套校验逻辑。

> 「只在测试环境关闭校验」是最危险的折中。它让测试环境与生产的代码路径不一致，校验失效的 bug 只会在上线后暴露。

## 其他常见坑

**不校验证书有效期。** 有的实现只验签名，不检查时间窗口，过期数年的证书照样通过。要特别注意设备时钟不可信的场景（嵌入式设备没有 RTC），这时需要安全的时间源，而不是关掉时间校验。

**只检查吊销状态中的一端。** OCSP 常因性能和可用性问题被关闭（软失败），CRL 又往往过大。实际取舍是：对高价值连接用 OCSP stapling 或 OCSP must-staple，对普通连接至少保留吊销列表的定期拉取，并接受软失败带来的残余风险。

**协议版本与套件降级。** 为了兼容老设备放开 TLS 1.0/1.1 和 RC4、3DES，等于把已知弱点重新引入。用 `minimum_version` 显式设下限，并禁用 CBC 类套件优先 AEAD。

**证书固定（pinning）用错。** 把叶子证书的哈希写进客户端，一旦续期就全线断连。真要固定，应固定中间 CA 的公钥（SPKI），并预留备用 pin 与远程更新机制，否则运维事故比安全收益更常见。

**重定向后的校验丢失。** 客户端跟随 302 跳到另一台主机时，如果复用了原始连接或跳过了新主机的校验，就会出现校验盲区。每一次新连接都要独立完成完整校验。

## 加固清单

- 禁止在生产代码中出现关闭校验的开关，用静态检查或 lint 规则拦截。
- 显式设置 `verify_mode=CERT_REQUIRED` 与 `check_hostname=True`，并传入 `server_hostname`。
- 最低版本 TLS 1.2，优先 TLS 1.3，禁用 RC4/3DES/CBC 优先套件。
- 校验 `extendedKeyUsage` 与 `basicConstraints`，不只验签名。
- 私有 CA 只把根证书加入信任库，禁止把叶子证书加白。
- 为证书到期设置监控告警，提前 30 天提醒续期。
- 固定证书时固定 SPKI 并保留备份 pin。

## 参考资料

- RFC 8446 · The Transport Layer Security (TLS) Protocol Version 1.3
- RFC 5280 · Internet X.509 Public Key Infrastructure Certificate and CRL Profile
- OWASP · Transport Layer Security Cheat Sheet
- NIST SP 800-52 Rev.2 · Guidelines for TLS Implementations
