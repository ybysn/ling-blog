---
title: HTTP/1.1、HTTP/2 与 HTTP/3 的关键差异
slug: http-versions
date: 2026-12-18
description: 从队头阻塞到二进制分帧，梳理三代 HTTP 在连接复用、头部压缩与多路复用上的真实差异，附验证命令与 Nginx 配置。
category: 网络与协议
tags: [HTTP, 网络协议, 性能优化]
---

同一个接口从 HTTP/1.1 升到 HTTP/2，页面在弱网下反而更慢，这种反直觉的结果说明版本号本身并不等于性能。三代协议的方法、状态码与头部语义几乎没变，改动全都落在传输方式上：怎么少建连接、怎么少发重复字节、怎么把阻塞的影响圈得更小。顺着这条线索看下去，从队头阻塞到二进制分帧、从 HPACK 到 QUIC，每项设计为何出现、代价在哪里，都会变得容易判断，也更容易在做升级决策时不被口号带走。

## 一条主线：三代协议都在解决同一个问题

HTTP 的语义（方法、状态码、头部）十几年来几乎没变，变的只有**传输方式**。从 1.1 到 3，所有改动都围绕三件事：**连接复用、头部开销、阻塞粒度**。

理解这一点之后很多细节就不用死记了：凡是能减少连接建立次数、减少重复传输字节、把阻塞从连接级降到请求级的手段，都会出现在后续版本里。反过来，凡是声称「HTTP/3 更快所以一定用 HTTP/3」的说法，都要打个问号。

## HTTP/1.1：文本协议与队头阻塞

HTTP/1.1 相对 1.0 最重要的改进是**默认开启持久连接**（`Connection: keep-alive`），一个 TCP 连接可以串行发多个请求。它还有 pipelining（管线化），允许不等响应就连续发请求，但响应必须按请求顺序返回，浏览器基本放弃了它。

代价是**队头阻塞（Head-of-Line Blocking）**：

- 同一个连接上，前一个请求慢，后面的请求全部被堵住；
- 浏览器只能靠**开多个连接**绕过，对同一域名通常 6 个，于是资源多的页面会出现排队；
- 请求头部是纯文本且每次都重复发送，Cookie 动辄几百字节，头部可能比正文还大。

另外，HTTP/1.1 的头部没有任何压缩，这在移动网络下影响很明显。

## HTTP/2：二进制分帧与多路复用

HTTP/2（RFC 9113，前身是 RFC 7540）不改语义，只改传输：

1. **二进制分帧**：把消息切成带类型和流标识的帧（DATA、HEADERS、SETTINGS、PING、RST_STREAM 等），不再是文本流；
2. **多路复用**：一个 TCP 连接上并行跑多个 stream，每个 stream 有独立编号，接收端按 stream id 重组。阻塞粒度从「连接」降到「流」；
3. **HPACK 头部压缩**（RFC 7541）：静态表 + 动态表 + 哈夫曼编码，重复头部只发索引；
4. **流优先级**：最初的依赖树模型在实践中效果不佳，RFC 9113 已将其弃用；
5. **服务器推送（Server Push）**：Chrome 106 已移除支持，实践收益很小，基本可以忽略。

关键限制在于：**HTTP/2 的多路复用建立在一条 TCP 连接上**。TCP 保证字节流的严格顺序，一旦某个包丢失，整条连接上所有流都要等重传，这就是 **TCP 层的队头阻塞**。在丢包率高的网络下，HTTP/2 可能比开多个连接的 HTTP/1.1 更慢——这不是错觉，CDN 厂商在这类场景会主动回落。

## HTTP/3：把 TCP 换成 QUIC

HTTP/3（RFC 9114）把传输层从 TCP 换成 **QUIC**（RFC 9000）。QUIC 跑在 UDP 之上，自己做可靠性、拥塞控制和加密。

| 能力 | HTTP/1.1 | HTTP/2 | HTTP/3 |
|---|---|---|---|
| 传输层 | TCP | TCP | QUIC（UDP） |
| 多路复用 | 靠多连接 | 单连接多流 | 单连接多流 |
| 队头阻塞 | 连接级 | TCP 层阻塞 | 流级，互不影响 |
| 头部压缩 | 无 | HPACK | QPACK |
| 加密 | 可选（HTTPS） | 事实必需 | 内建 TLS 1.3 |
| 建连往返 | TCP 1 RTT + TLS | 同左 | 1 RTT，复用时 0 RTT |
| 连接迁移 | 不支持 | 不支持 | 支持（Connection ID） |

QPACK 与 HPACK 的差别值得单独说一句：HPACK 依赖 TCP 的严格有序，所以可以无脑更新动态表；QUIC 的流是独立的，为了不因为头部解压产生新的队头阻塞，QPACK 需要显式确认哪些动态表条目已经同步。

**连接迁移**是 QUIC 特有的能力：连接用 Connection ID 标识而不是四元组，手机从 WiFi 切到 5G 时 IP 变了，连接还能续上，不用重新握手。

## 如何验证

```bash
# 查看协商到的协议版本（看响应行里的 HTTP/ 前缀）
curl -sI --http2 https://example.com | head -1
curl -sI --http3 https://example.com | head -1   # 需要 curl 编译时带 HTTP/3 支持

# 查看 ALPN 协商结果
openssl s_client -connect example.com:443 -alpn h2,http/1.1 </dev/null 2>/dev/null | grep ALPN

# 确认 QUIC 用的 UDP 443 是否可达
nc -vzu example.com 443
```

Nginx 侧的最小配置（1.25.1 之后 `http2` 从 `listen` 的参数变成了独立指令）：

```nginx
server {
    listen 443 ssl;
    listen 443 quic reuseport;

    http2 on;

    ssl_certificate     /etc/nginx/certs/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/privkey.pem;
    ssl_protocols       TLSv1.3;

    # 告诉浏览器后续可以尝试 h3
    add_header Alt-Svc 'h3=":443"; ma=86400';

    location / {
        proxy_pass http://127.0.0.1:8080;
    }
}
```

`Alt-Svc` 是关键：浏览器第一次访问走的还是 HTTP/2，看到这个响应头之后才会在后续请求里尝试 h3，并按 `ma` 指定的秒数缓存这个信息。

## 协议版本到底在哪一步确定

很多人以为协议版本是靠请求头协商的，其实 HTTPS 上它由 **TLS 握手里的 ALPN 扩展**（RFC 7301）决定：客户端在 `ClientHello` 里列出自己支持的协议（`h2`、`http/1.1`），服务器从中选一个写进 `ServerHello`。握手一结束版本就定了，后续报文里不会再改。

这解释了两个常见现象：

- `curl` 不加 `--http2` 时，即使服务器支持 h2，看到的也是 `HTTP/1.1`，因为客户端没在 ALPN 里声明；
- 服务器不支持 h2 时协商会落到 `http/1.1`，客户端**不会重试**，也不会报错。

HTTP/3 是例外，它跑在 QUIC 上，靠的是响应头 `Alt-Svc` 或者 DNS 的 HTTPS 记录（RFC 9460）来发现，而不是 TLS 握手。

## 压测时怎么比较三代协议

比较协议时最容易犯的错是「只测单请求延迟」。正确的做法是固定变量：

| 变量 | 为什么要固定 |
|---|---|
| 连接复用 | 新建连接与复用连接的差距远大于协议差距 |
| 资源数量与大小 | 大量小文件才体现头部压缩和多路复用的价值 |
| 丢包率 | HTTP/2 的优势在丢包时反转，必须模拟弱网 |
| TLS 版本 | 只开 TLS 1.3，避免协商差异干扰结论 |

```bash
# h2load 同时支持 h1/h2，注意 -c 并发连接数、-n 总请求数
h2load -n 10000 -c 100 --warmup-time=5s https://example.com/index.html
h2load --alpn-list=http/1.1 -n 10000 -c 100 https://example.com/index.html

# 模拟 3% 丢包与 50ms 延迟，观察 HTTP/2 的退化
sudo tc qdisc add dev eth0 root netem loss 3% delay 50ms
sudo tc qdisc del dev eth0 root
```

如果只测「首字节时间」，三代协议差别很小；真正拉开差距的是**同一个连接上加载几十个资源的总耗时**，这才是真实页面的形态。

## 常见坑

- **以为 HTTP/2 一定更快**：丢包严重的网络（弱网移动端）上，单连接多路复用的 TCP 阻塞会让它比多连接 HTTP/1.1 更差。要按用户网络分布来看指标，而不是只看平均值。
- **域名分片在 2/3 时代是负优化**：HTTP/1.1 时代拆域名是为了绕过 6 连接上限，HTTP/2 之后拆域名等于多开几条连接、多做几次握手，反而更慢。
- **HTTP/3 的 UDP 被中间设备丢弃**：企业防火墙、部分运营商对 UDP 443 限速或直接丢包，必须保留 HTTP/2 回落路径，不要只开 quic。
- **0-RTT 的重放风险**：QUIC 的 0-RTT 数据不保证不被重放，只适用于幂等请求（如 GET 静态资源），下单、支付这类接口不能走早期数据。
- **`http2 on;` 与旧写法混用**：`listen 443 ssl http2;` 在新版 Nginx 会给出废弃警告，需要统一改掉，否则容易在两处配置里只生效一处。

## 参考资料

- RFC 9110 · HTTP Semantics
- RFC 9113 · HTTP/2
- RFC 9114 · HTTP/3
- RFC 9000 · QUIC: A UDP-Based Multiplexed and Secure Transport
