---
title: HTTP/2 帧、多路复用与 HPACK
slug: http2-frame-and-multiplexing
date: 2026-10-23
description: 二进制分帧层如何把一条 TCP 连接切成多个并发流，HPACK 又如何用静态表与动态表把重复的头部压到几个字节。
category: 网络与协议
tags: [HTTP/2, 多路复用, 头部压缩]
---

抓一次 HTTP/2 的包，看到的是一堆二进制而不是可读文本，这正是它换来的能力：一条 TCP 连接上同时跑上百个请求。九字节固定头部加一个流 ID，让帧交错发送、按流重组，浏览器也不必再靠多条并行连接凑并发。往下追问，流的状态机与两级流控窗口、HPACK 的静态表与动态表各自省掉了哪些字节、实现又在哪里容易出错，这些问题合起来决定了服务端那几行配置该怎么写。

## 为什么要二进制分帧

HTTP/1.1 的报文是纯文本，头部和正文靠空行分隔。文本协议好调试，但有两个硬伤：解析要处理各种空白和换行变体，而且**没法在一连接上并发**。浏览器于是开 6 条并行连接，每条连接各自握手、各自慢启动，服务端还要为每条连接维护状态。

HTTP/2 的做法是加一层**二进制分帧层**（framing layer）：所有通信都切成带类型、带标志、带流 ID 的帧，帧之间没有空行，靠长度字段定界。

```text
+-----------------------------------------------+
| Length (24) | Type (8) | Flags (8) | R (1)+Stream (31) |
+-----------------------------------------------+
|                Frame Payload (Length 字节)        |
+-------------------------------------------------+
```

9 字节的固定头部（9 octets），其中流 ID 占 31 位。所有帧类型共用这个头部：

| 帧类型 | 编号 | 作用 |
|---|---|---|
| DATA | 0x0 | 携带正文，流级流控 |
| HEADERS | 0x1 | 请求/响应头部，可能带 END_HEADERS |
| PRIORITY | 0x2 | 声明依赖与权重（RFC 9113 中废弃） |
| RST_STREAM | 0x3 | 终止单个流，不影响连接 |
| SETTINGS | 0x4 | 连接级参数协商 |
| PUSH_PROMISE | 0x5 | 服务端推送预告 |
| PING | 0x6 | 探活，要求对端回同样内容的 PING |
| GOAWAY | 0x7 | 优雅关闭连接，告知最后一个流 ID |
| WINDOW_UPDATE | 0x8 | 更新流控窗口 |
| CONTINUATION | 0x9 | 续传头部块 |

> 二进制分帧最大的收益不是「压缩」，而是**把连接变成了可以并发的通道**。有了流 ID，一个 TCP 连接上可以同时跑上百个请求，不再需要「开 6 条连接」这种凑合方案。代价是抓包不能直接看了——`tcpdump` 里看到的是二进制，得用 `nghttp2` 或 Wireshark 的 HTTP/2 解码器。

## 多路复用与流

流（stream）是 HTTP/2 的逻辑通道，用 31 位无符号整数标识。客户端发起的流 ID 是奇数，服务端发起（推送）的是偶数，两边各自递增，互不冲突。

流的生命周期有四个状态：`idle → open → half-closed (local/remote) → closed`。`END_STREAM` 标志表示这个方向不再有数据；双向都结束，流就关闭。要提前取消，发 `RST_STREAM`。

一个关键的设计选择：**流是独立的，连接是共享的**。流的错误不应该影响连接。某个流遇到应用层异常，发 `RST_STREAM` 就够了；只有协议级错误（帧格式错、流控违规）才用 `GOAWAY` 关掉整条连接。

### 流控：连接级 + 流级两层

HTTP/2 的流控和 TCP 完全独立，是**信用制（credit-based）**：接收方声明自己愿意收多少字节（初始窗口 65535 字节），发送方每发一点就扣减，收到 `WINDOW_UPDATE` 再补充。

- **流级窗口**：防止某一个大响应把整个连接堵死；
- **连接级窗口**：防止所有流加起来超过接收方的处理能力。

`SETTINGS_INITIAL_WINDOW_SIZE` 可以改初始值，但它只影响流级窗口，**连接级窗口不能用它改**，只能靠发 `WINDOW_UPDATE` 在连接开头发一次。这个区别经常被实现搞错，导致大文件传输时吞吐上不去。

> HTTP/2 流控的常见坑：连接级窗口默认只有 65535 字节，如果不主动发 `WINDOW_UPDATE` 扩大，一条连接的理论吞吐上限就是 64KB 除以 RTT。RTT 50ms 的链路上，这只有 1.3MB/s 左右。生产环境通常把初始连接窗口调到 1MB 以上。

## HPACK：头部压缩

HTTP 头部的重复率极高。同一个域名下所有请求都带一样的 `User-Agent`、`Accept`、`Cookie`，几 KB 的头部在几百次请求里反复传，浪费惊人。HPACK（RFC 7541）用三招压缩：

1. **静态表**：61 个高频头部预先编好号，`method: GET` 是索引 2，`content-type: text/html` 是索引 30。传一个索引就够，1 个字节。
2. **动态表**：按出现顺序缓存最近用过的头部，编号从 62 开始。重复出现时只传索引。
3. **哈夫曼编码**：对字面值部分做静态哈夫曼编码，字母表只有 257 个符号（含 EOS）。

```text
# 一个典型的请求头部块（解码后）
:method: GET            -> 索引 2        (静态表)
:scheme: https          -> 索引 7        (静态表)
:path: /                -> 索引 4        (静态表)
:authority: example.com -> 字面值 + 名字索引 1
user-agent: ...         -> 字面值 + 动态表编号
```

`:method`、`:scheme`、`:path`、`:authority` 这四个是**伪头部**（pseudo-header），必须以 `:` 开头、必须出现在所有普通头部之前，替代了 HTTP/1.1 的请求行。这个约束让路由解析变简单，但实现出错时症状很隐蔽——有些服务器对顺序不对的伪头部直接回 `PROTOCOL_ERROR`。

### 动态表与内存

动态表是**有状态的**，每条连接一份，按 FIFO 淘汰。`SETTINGS_HEADER_TABLE_SIZE` 控制上限，默认 4096 字节。HPACK 的另一个安全考量是**压缩侧信道**：CRIME 攻击证明，如果攻击者能控制一部分输入并观察压缩后的大小，就能推断出敏感数据（比如 Cookie）。HTTP/2 的实现因此提供了 `SETTINGS_HEADER_TABLE_SIZE=0` 的选项来关闭动态表，代价是压缩率大幅下降。

## 与 HTTP/1.1 的取舍

| 维度 | HTTP/1.1 | HTTP/2 |
|---|---|---|
| 并发方式 | 多连接（浏览器限 6 条）或管线化 | 单连接多流 |
| 头部格式 | 文本，逐行 | 二进制帧 + HPACK |
| 头部压缩 | 无（gzip 正文） | HPACK 静态/动态表 + 哈夫曼 |
| 服务端推送 | 无 | PUSH_PROMISE（实践中已大量弃用） |
| 优先级 | 无 | PRIORITY 树（RFC 9113 废弃，改用 extensible priorities） |
| 队头阻塞 | 连接级 | 流级（但仍受 TCP 层队头阻塞影响） |

一个反直觉的结论：**HTTP/2 的头部压缩可能让某些场景变慢**。动态表要求头部按顺序处理，同一个连接上的流头部必须串行解码；高并发下这个串行点会成为 CPU 瓶颈。这也是 HTTP/3 改用 QPACK 的原因之一——QPACK 允许头部块在多个流上独立解码，用「先发动态表更新，再引用」的方式解决依赖，代价是要处理阻塞等待。

## 实践观察

```bash
# 用 nghttp 抓 HTTP/2 帧级别日志
nghttp -nv https://example.com/ | head -40
# 看协商结果（ALPN 是否为 h2）
curl -sI --http2 https://example.com | head -3
openssl s_client -connect example.com:443 -alpn h2 2>/dev/null | grep ALPN
# 看 SETTINGS 帧与窗口
nghttp -v https://example.com/ 2>&1 | grep -A2 SETTINGS
```

服务端需要 TLS 层通过 ALPN 宣告 `h2`。如果 ALPN 协商失败，客户端会静默回落到 HTTP/1.1——所以「HTTP/2 没生效」的第一检查点是 ALPN 结果，而不是 nginx 的 `http2` 指令有没有写。

## 常见坑

**单向大流饿死其它流**：HTTP/2 没有强制的公平调度。如果一条流持续占满连接窗口，其它流的头部就得排队。虽然 `WINDOW_UPDATE` 是公平分配信用的，但 TCP 层的发送队列仍然是先来先服务，大响应会挤占小请求。

**RST_STREAM 被中间设备注入**：某些设备为了绕过 TLS 检查，会主动发 RST_STREAM 打断流。看到大量「莫名其妙的流重置」且客户端日志与抓包不一致，要怀疑中间盒。

**回退到 HTTP/1.1 后性能变差**：HTTP/2 优化过的站点（大量小资源、精细的头部）在 HTTP/1.1 下表现更差，因为连接数限制重新生效。做灰度或降级方案时要把这个因素考虑进去。

**PRIORITY 的废弃**：RFC 9113 把 HTTP/2 的优先级依赖树废弃了，因为实现复杂、效果差、还被用来做 DoS。现在是依赖 RFC 9218 的 Extensible Priorities（`Priority` 头 + `PRIORITY_UPDATE` 帧）。看到旧文档里讲「依赖树」要保持警惕。

## 参考资料

- RFC 9113 · HTTP/2
- RFC 7541 · HPACK: Header Compression for HTTP/2
- RFC 9218 · Extensible Prioritization Scheme for HTTP
- 《HTTP 权威指南》（HTTP: The Definitive Guide），第 10-11 章
