---
title: WebSocket、SSE 与长轮询：实时通信怎么选
slug: websocket-vs-sse
date: 2026-10-12
description: 三种实时通信方案在协议、方向、开销与运维上的差异，配可运行示例与选型判据，帮你避开连接数、代理超时与心跳的坑。
category: 网络与协议
tags: [WebSocket, 实时通信, HTTP]
---

聊天窗口、行情推送、导出进度条都被叫作「实时」，但数据究竟只是单向流下来，还是双方要随时来回发，这一条就决定了选型的大半。把短轮询、长轮询、SSE 与 WebSocket 放在协议、方向、消息边界和运维成本上逐项对照，差别立刻显出来。这篇配了可运行的示例与判据，也交代连接数、代理超时与心跳这几个上线之后才会痛的地方。

## 先看要解决的问题是什么

「实时」这个需求其实分两类，先分清再选型：

- **服务器主动推送**：行情、通知、进度、日志流。数据流向是单向的（服务端 → 客户端），客户端偶尔发一条指令。
- **双向高频交互**：聊天、协同编辑、在线游戏、远程终端。双方都要随时发，且延迟敏感。

这个区分决定了八成选型：**单向推送优先 SSE，双向交互才上 WebSocket**。

## 四种方案对比

| 维度 | 短轮询 | 长轮询 | SSE | WebSocket |
|---|---|---|---|---|
| 协议 | HTTP | HTTP | HTTP | 独立协议（`ws://`/`wss://`） |
| 方向 | 客户端拉 | 客户端拉 | 服务端推（单向） | 双向 |
| 数据格式 | 任意 | 任意 | 只能是文本（UTF-8） | 文本 + 二进制 |
| 消息边界 | 无 | 无 | 有（事件分隔） | 有（帧） |
| 自动重连 | 需自己写 | 需自己写 | **浏览器内置** | 需自己写 |
| 穿透代理 | 好 | 好 | 好（就是 HTTP） | 需支持 Upgrade |
| 连接数 | 高 | 中 | 中（HTTP/2 下可复用） | 低（一条长连接） |
| 服务端推送延迟 | 轮询间隔 | 即时 | 即时 | 即时 |

**短轮询**不是完全没用：数据变更极低频（比如每 5 分钟一次），或者只在用户点击时查询，轮询最省事，别为了「实时」三个字硬上长连接。

## 长轮询：最古老的妥协

客户端发请求，服务端**不立即返回**，而是挂着（hold）直到有数据或超时，返回后客户端立刻发下一个请求。

```js
async function longPoll() {
  while (true) {
    try {
      const res = await fetch('/api/poll?since=' + lastId);
      const data = await res.json();
      handle(data);
    } catch (e) {
      await new Promise(r => setTimeout(r, 1000)); // 出错退避
    }
  }
}
```

服务端的实现要点：**必须有超时**（一般 30~60 秒），否则挂起的请求会占满工作线程。超时后返回 `204 No Content`，客户端接着发下一个。

长轮询的问题：每次返回都要重新建请求，头部重复传输；服务端要维持大量挂起连接，对线程模型不友好（PHP-FPM、传统 Tomcat 这类一连接一线程的架构尤其吃力）。

## SSE：被低估的方案

Server-Sent Events 就是普通的 HTTP 长连接，响应头是 `Content-Type: text/event-stream`，连接保持不关闭，服务端往里写文本。

服务端（Node.js + Express）：

```js
app.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no', // 告诉 Nginx 不要缓冲
  });

  const timer = setInterval(() => {
    res.write(`id: ${Date.now()}\n`);
    res.write(`event: tick\n`);
    res.write(`data: ${JSON.stringify({ ts: Date.now() })}\n\n`); // 注意空行结尾
  }, 1000);

  req.on('close', () => clearInterval(timer)); // 必须清理，否则内存泄漏
});
```

客户端：

```js
const es = new EventSource('/events');
es.addEventListener('tick', (e) => console.log(JSON.parse(e.data)));
es.onerror = () => console.log('浏览器会自动重连');
```

几个必须知道的细节：

- **消息以 `\n\n` 结尾**，缺了空行浏览器不会触发事件，这是最常见的「写了但收不到」原因；
- `id:` 字段配合客户端发送的 `Last-Event-ID` 请求头，可以做**断线续传**，服务端据此从上次位置补发；
- 默认只支持 GET，不能自定义请求头，所以**鉴权要么靠 Cookie，要么把 token 放 query 参数**（注意日志泄露风险）；
- `EventSource` **自动重连**，但重连间隔由浏览器决定（默认约 3 秒），不能自定义；
- HTTP/1.1 下浏览器对同域名最多 6 个连接，开 6 个 SSE 标签页就会把连接占满，导致其他请求排队。**上 HTTP/2 就没这个问题**。

## WebSocket：双向全双工

WebSocket 用一次 HTTP `Upgrade` 握手切换到独立协议，之后帧格式是二进制的：

```
GET /chat HTTP/1.1
Host: example.com
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
Sec-WebSocket-Version: 13
```

服务端返回 `101 Switching Protocols` 后，这条 TCP 连接就归 WebSocket 了。握手阶段可以复用 Cookie 和自定义头，这一点比 SSE 灵活。

```js
const ws = new WebSocket('wss://example.com/chat');

ws.onopen = () => ws.send(JSON.stringify({ type: 'join', room: '1' }));
ws.onmessage = (e) => console.log(JSON.parse(e.data));

// 心跳：很多代理 60 秒无数据就断开空闲连接
const hb = setInterval(() => {
  if (ws.readyState === WebSocket.OPEN) ws.send('ping');
}, 30000);
ws.onclose = () => clearInterval(hb);
```

代价：

- **断线重连要自己写**（指数退避 + 重连后的状态补拉）；
- **消息边界要自己设计**（`type` 字段、请求-响应关联 id、分片）；
- **无法走普通 HTTP 缓存、鉴权、限流中间件**，网关需要专门支持；
- 服务端要维护**连接状态**，横向扩容时需考虑粘性会话或引入 Redis 广播，否则 A 机上的用户收不到 B 机推送。

## 选型判据

| 场景 | 推荐 |
|---|---|
| 通知、进度、日志流、AI 流式输出 | SSE |
| 行情推送（单向下行） | SSE 或 WebSocket |
| 聊天、协同编辑、游戏 | WebSocket |
| 数据几乎不变 | 短轮询 |
| 老旧架构、无长连接能力 | 长轮询 |

补充两点：

**AI 流式输出（token 逐字返回）本质就是 SSE**。OpenAI 的接口返回 `text/event-stream`，也是这个原因——单向、文本、需要断点续传，全对上了。

**SSE 也能做「双向」的假象**：客户端发指令时用普通 `POST`，服务端把结果推回 SSE 流里。绝大多数「要双向」的需求其实一条上行 HTTP 就够了，不必上 WebSocket。

## 服务端扩容与连接治理

长连接会把「无状态的服务」变成「有状态的服务」，这是从轮询切到推送时最容易被低估的成本。

**消息广播**：用户 A 在机器 1，用户 B 在机器 2，A 要推消息给 B。单机内存里的连接表帮不上忙，必须引入一个广播通道：

```
[机器1 连接表] ─┐
                ├─▶ Redis Pub/Sub / Kafka ─▶ 所有机器收到后推给本地连接
[机器2 连接表] ─┘
```

Redis Pub/Sub 实现简单但不保证投递（订阅者掉线期间的消息丢失）；要可靠性得上 Kafka 或 Redis Streams，代价是复杂度。

**连接数的量级**：单机 C10K 对现代内核已经不是问题（`epoll` + 合理的 `ulimit -n`），瓶颈往往在内存——每个连接要一个 socket 缓冲区（默认读缓冲可能几十 KB），10 万连接就是几个 GB。`net.ipv4.tcp_rmem/tcp_wmem` 和 `net.core.rmem_max` 决定了实际占用，调小能提升连接密度，但要确认不会限制吞吐。

**优雅发布**：滚动更新时旧实例要断开长连接，客户端必须能重连到新实例。做法是先摘流量（从注册中心下线），给几秒让客户端重连，再停进程。如果不做，用户会看到「每发一次版就断线一次」。

**心跳与超时的配合**：心跳间隔要小于链路上所有中间设备的最短空闲超时。实践值：Nginx `proxy_read_timeout 60s`，应用层心跳 30 秒，LB 空闲超时如果只有 30 秒则心跳要压到 15 秒。三者有一个不匹配，就会变成「莫名其妙每 60 秒断一次」。

## 常见坑

- **Nginx 缓冲了 SSE**：默认 `proxy_buffering on` 会把流攒在缓冲区，客户端看到的不是实时而是每几十 KB 一次。必须加 `X-Accel-Buffering: no` 或 `proxy_buffering off;`。
- **代理空闲超时**：Nginx 默认 `proxy_read_timeout 60s`，云厂商 LB 通常 60 秒，空闲连接会被掐断。要么调大超时，要么 30 秒发一次心跳/注释行。
- **连接数打满**：HTTP/1.1 下 SSE 占连接，浏览器同域名上限 6 个；服务端也要确认文件描述符上限（`ulimit -n`）够用。
- **忘了清理定时器和监听**：`req.on('close')` 里不 `clearInterval`，客户端断开后定时器继续跑，CPU 和内存慢慢爬升。
- **WebSocket 的跨域**：握手阶段不校验 `Origin` 会被任意站点借用用户 Cookie 连接（CSWSH），服务端必须校验来源。
- **`onmessage` 里没判断 `typeof e.data`**：文本帧是 `string`，二进制帧得到 `Blob`/`ArrayBuffer`，直接 `JSON.parse` 会抛错。

## 参考资料

- RFC 6455 · The WebSocket Protocol
- HTML Standard（WHATWG）· Server-sent events
- MDN Web Docs：Server-sent events、WebSocket API
- Nginx 官方文档：ngx_http_proxy_module（proxy_buffering）
