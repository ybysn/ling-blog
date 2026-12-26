---
title: 邮件协议：SMTP、POP3 与 IMAP
slug: smtp-imap-email-protocols
date: 2026-10-21
description: 邮件是唯一还在用「存储转发」的互联网服务。SMTP 负责投递、IMAP 负责同步、POP3 负责下载，三者的状态模型完全不同。
category: 网络与协议
tags: [SMTP, IMAP, 应用层]
---

按一下发送键，邮件并不直接飞进对方的收件箱：它先交给自己的发送服务器，再靠 DNS 查出收件域的邮件服务器，中间可能被若干网关接力转发。邮件是互联网上少数仍在用存储转发的服务，没有「客户端直连服务端取数据」这种模型。这篇顺着这条链路讲 SMTP 的命令应答对话、反垃圾的几道关卡，再对比 IMAP 与 POP3 两种状态模型，并给出能用命令行验证的做法。

## 一封邮件要走几步

邮件系统和 Web 最大的区别是：**它没有「客户端直接连服务端拿数据」这种模型**，而是靠多方接力投递。一封从 a@example.com 到 b@example.org 的邮件，大致经过：

1. **MUA → MSA**：客户端用 SMTP（通常 587 端口，STARTTLS）把邮件交给自己的发送服务器；
2. **MSA → MTA**：发送方的邮件服务器通过 DNS 的 MX 记录找到收件域的邮件服务器；
3. **MTA → MTA**：中间可能经过若干跳转发（企业网关、反垃圾网关）；
4. **MTA → MDA**：收件域服务器把邮件投进用户的邮箱（Maildir 或 mbox）；
5. **MDA → MUA**：用户客户端用 IMAP 或 POP3 取信。

| 协议 | 端口 | 用途 | 是否保持状态 |
|---|---|---|---|
| SMTP 提交 | 587 | 客户端提交待发邮件 | 否 |
| SMTP 中继 | 25 | 服务器之间投递 | 否 |
| SMTPS | 465 | 隐式 TLS 的提交 | 否 |
| IMAP | 143 | 读取、管理邮箱 | 是，多客户端同步 |
| IMAPS | 993 | 隐式 TLS | 是 |
| POP3 | 110 | 下载并（通常）删除 | 弱 |
| POP3S | 995 | 隐式 TLS | 弱 |

> 25 端口是「服务器之间」用的，587 才是「客户端提交」用的。把用户客户端配成 25 端口会经常失败——很多网络和云厂商封禁 25 出向以遏制垃圾邮件，而且 25 端口通常要求服务器对服务器认证，普通客户端过不去。

## SMTP：命令-应答的对话

SMTP 是纯文本协议，一轮对话就是「客户端发一行命令，服务端回一行三位数字状态码」。

```text
S: 220 mail.example.org ESMTP Postfix
C: EHLO client.example.com
S: 250-mail.example.org
S: 250-SIZE 10240000
S: 250-STARTTLS
S: 250 AUTH PLAIN LOGIN
C: STARTTLS
S: 220 2.0.0 Ready to start TLS
C: MAIL FROM:<a@example.com>
S: 250 2.1.0 Ok
C: RCPT TO:<b@example.org>
S: 250 2.1.5 Ok
C: DATA
S: 354 End data with <CR><LF>.<CR><LF>
C: Subject: Hello
C: 
C: body...
C: .
S: 250 2.0.0 Ok: queued as 3F4A5B
C: QUIT
S: 221 2.0.0 Bye
```

注意几个细节：**`DATA` 的结束是一个单独成行的点**，所以正文里以 `.` 开头的行必须被转义成 `..`（点填充，dot-stuffing），否则会被误判为结束。这是 SMTP 最古老的「转义」设计，实现收发两端都得处理。

### 为什么 SMTP 靠「存储转发」

投递是异步的：收件人的服务器可能离线、可能暂时拒收。SMTP 的应答码设计就是为这个场景服务的——**4xx 是临时失败，稍后重试；5xx 是永久失败，直接退信**。发送方把失败的邮件放进队列，按退避策略重试（通常几小时到几天），最终放弃时给发件人发一封退信（bounce）。

> 邮件不是「发送即到达」。SMTP 返回 250 只表示「对方服务器接受了」，不表示「对方用户看到了」。真正的投递失败通知（DSN）是异步到达的另一封邮件。这一点决定了邮件不适合做实时通知，也不该被当作可靠消息队列。

## 反垃圾的三大支柱

因为 SMTP 本身没有认证，发件人可以伪造任意 `MAIL FROM`，所以现代邮件几乎全靠三个附加机制：

- **SPF**（Sender Policy Framework）：在 DNS 里用 TXT 记录声明「哪些 IP 可以代表这个域发信」。接收方检查发信 IP 是否在列表内。
- **DKIM**（DomainKeys Identified Mail）：发件服务器用私钥给邮件头部和正文签名，公钥放在 DNS 里。接收方验证签名，确保内容未被篡改。
- **DMARC**：把 SPF/DKIM 的结果和 From 头里的域名对齐，并声明「失败时怎么办」（none/quarantine/reject）。它本身不认证，是策略层。

```bash
# 查 SPF 记录
dig TXT example.com +short | grep spf
# 查 DKIM（selector 由发件方声明，常见 default、s1、google）
dig TXT default._domainkey.example.com +short
# 查 DMARC 策略
dig TXT _dmarc.example.com +short
# 查 MX 与优先级
dig MX example.com +short
```

三者组合才有效：只有 SPF，邮件可以被转发后丢失来源认证（转发会改变发信 IP）；只有 DKIM，攻击者可以发未签名的伪造邮件；DMARC 的作用是要求「至少一个通过，且域名对齐」，并给出处置动作。**配了 SPF 和 DKIM 但没配 DMARC，等于没告诉对方该怎么处理验证失败的信**。

## IMAP 与 POP3：两种状态模型

这两个协议的差异，本质是「邮件状态存在哪」。

**POP3** 把服务器当邮筒：连接、列出、取走、删除。状态在客户端本地。换一台设备就看不到之前的邮件，多设备之间不同步。它的优点是简单、离线可用、不占服务器空间。老式客户端默认「下载后删除」，于是邮件只在那一台电脑上。

**IMAP** 把服务器当邮箱本体：邮件留在服务器，客户端维护一个本地缓存。文件夹、已读/未读、星标、删除标记都是服务器端状态，多设备登录看到一致。它为此引入了一套完整的命令集和状态同步机制：

| 能力 | POP3 | IMAP |
|---|---|---|
| 邮件存储位置 | 客户端 | 服务器 |
| 多设备同步 | 否 | 是 |
| 文件夹/标签 | 无 | 有（`SELECT`/`LIST`） |
| 部分下载 | 只能整封 | 可以只取头部或某个 MIME 段 |
| 服务端搜索 | 不支持 | 支持（`SEARCH` 由服务端执行） |
| 状态管理 | 简单（UIDL） | 复杂（UID、UIDVALIDITY、\Seen 等标志） |

IMAP 的关键概念是 **UID 和 UIDVALIDITY**：UID 在同一邮箱内单调递增、永不复用；UIDVALIDITY 在邮箱被重建时会变化，客户端发现 UIDVALIDITY 变了就必须丢弃本地缓存重新同步。这套机制保证了客户端缓存不会错乱，代价是客户端实现复杂度高。

> IMAP 的「部分获取」是它比 POP3 更省流量的关键。`FETCH 1 (BODY.PEEK[HEADER.FIELDS (SUBJECT FROM)])` 只拿头部，`BODY.PEEK` 的 `PEEK` 表示「取内容但不要标记为已读」。不写 `PEEK` 的 `FETCH BODY[]` 会顺手把邮件标成 `\Seen`——很多邮件客户端的「打开就变已读」bug 就是这么来的。

## 实践：命令行验证

```bash
# 手工走一遍 SMTP（-S 显示证书信息，-starttls smtp 走 STARTTLS）
openssl s_client -connect smtp.example.com:587 -starttls smtp -quiet
# 走完 TLS 后按上面的对话逐行输入 EHLO / MAIL FROM / RCPT TO / DATA

# IMAP 用 openssl 连接后手工敲命令（993 是隐式 TLS，不需要 STARTTLS）
openssl s_client -connect imap.example.com:993 -quiet
# 然后输入：a1 LOGIN user pass
#           a2 LIST "" "*"
#           a3 SELECT INBOX
#           a4 FETCH 1 (FLAGS BODY.PEEK[HEADER])

# 检查邮件服务器的 TLS 与证书
openssl s_client -connect smtp.example.com:587 -starttls smtp </dev/null 2>/dev/null | grep -E 'subject=|Protocol'
```

## 常见坑

**发信被拒但没有明确错误**：先看退信里的 SMTP 应答码和增强状态码（如 `550 5.7.1`），再对照 SPF/DKIM/DMARC 三条 DNS 记录。`5.7.x` 基本都指向认证策略问题，`4.7.x` 是临时限流。

**IP 进入黑名单**：共享 IP 的发信服务器（尤其是 VPS）很容易因为邻居发垃圾邮件被整体拉黑。换 IP、加反向 DNS（PTR）、配好认证记录，是解封的三个前提。没有 PTR 记录的 IP 大量服务器会直接拒收。

**大附件与邮件大小限制**：SMTP 的 `SIZE` 扩展会声明上限，但链路上每一跳的限制都可能更小。附件会被 base64 编码膨胀约 33%，10MB 的附件对应 13MB 的报文。实际生产里大附件应该走对象存储 + 链接。

**邮件正文里的点**：自己实现 SMTP 客户端时忘了 dot-stuffing，正文里以 `.` 开头的行会让服务端提前结束 DATA，导致邮件被截断，而且服务端返回的还是 250（因为它以为你发完了）。

**IMAP 的并发连接限制**：多数服务商限制单账号的并发 IMAP 连接数（常见 5-10 个）。客户端多开标签页、或者忘了 `LOGOUT`，就会触发 `NO [LIMIT] Too many connections`。

## 参考资料

- RFC 5321 · Simple Mail Transfer Protocol
- RFC 9051 · Internet Message Access Protocol (IMAP) Version 4rev2
- RFC 1939 · Post Office Protocol - Version 3
- RFC 7208 · Sender Policy Framework (SPF) / RFC 7489 · DMARC
