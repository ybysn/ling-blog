---
title: 正向代理与反向代理：一句话分清，三张图看懂
slug: proxy-explained
date: 2026-12-24
description: 正向代理代表客户端、反向代理代表服务端。从请求流向、部署位置、典型用途三个角度彻底区分两者，并给出 Nginx 最小配置示例。
category: 网络与协议
tags: [代理, Nginx, HTTP, 网络基础]
featured: true
seeAlso: [proxy-protocol-and-l4-l7, http-caching, tls-handshake, cdn-and-p2p]
aliases: [正向代理, 反向代理, Forward Proxy, Reverse Proxy]
---

同一个「代理」两个字，一边替客户端出门办事，一边替服务器守在门口，判断口径只有一个：它站在谁那一边。分清之后，请求流向、部署位置和典型用途全都对得上。这篇从转发代理与隧道代理的差别讲起，讲透反向代理要传递哪些请求头、负载均衡为何是它的核心职责，以及长连接、超时设置与 502/504 的排查顺序。

## 一句话区分

**正向代理（Forward Proxy）代表客户端**：客户端主动把请求交给代理，由代理替自己去访问目标服务器。
**反向代理（Reverse Proxy）代表服务端**：客户端以为自己连的就是目标服务器，实际上是代理在背后接收请求、再转发给真正的后端。

判断口径只有一个：**代理站在谁那一边**。

| 维度 | 正向代理 | 反向代理 |
|---|---|---|
| 代表谁 | 客户端 | 服务端 |
| 谁知道代理存在 | 客户端需要显式配置 | 客户端通常无感知 |
| 部署位置 | 靠近客户端（内网出口、本机） | 靠近服务端（机房入口） |
| 隐藏的是谁 | 隐藏客户端身份 | 隐藏后端服务器 |
| 典型用途 | 科学上网、内网统一出口、缓存加速 | 负载均衡、TLS 终止、静态资源缓存、灰度发布 |

## 正向代理：替客户端出门

```
[客户端] ──请求──▶ [正向代理] ──请求──▶ [目标服务器]
   ▲                    │
   └────── 响应 ────────┘
```

典型场景：

1. **企业内网统一出口**：所有员工机器的外网流量先经过代理，便于审计、限流与缓存。
2. **本地开发代理**：Vite、webpack-dev-server 的 `proxy` 配置，本质就是本地正向代理，用来绕过浏览器跨域限制。
3. **匿名访问**：目标服务器看到的是代理的 IP，而不是真实客户端 IP。

最小示例（Vite 开发代理）：

```js
export default {
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
    },
  },
}
```

其中 `changeOrigin: true` 会把转发出去的 `Host` 头改成目标地址，很多后端框架按 `Host` 做路由，不加这个开关就会拿到本地 dev server 的域名。

## HTTP 代理的两种转发方式

代理拿到请求后怎么转发，取决于它看得见多少东西。这里有两种模式，理解它们能解释几乎所有「代理能干什么、不能干什么」的问题。

**转发代理（Forward Proxy）**：请求行里放的是绝对 URI，代理读得出目标地址。

```
GET http://example.com/index.html HTTP/1.1
Host: example.com
Proxy-Connection: keep-alive
```

代理解析出 `example.com`，建立到它的连接，转发时通常会把请求行改回相对形式。这种模式只能处理明文 HTTP，因为只有明文才读得到请求行。

**隧道代理（Tunnel Proxy）**：HTTPS 的目标路径藏在 TLS 里，代理读不到，于是浏览器改用 `CONNECT` 方法，要求代理开通一条裸 TCP 通道：

```
CONNECT example.com:443 HTTP/1.1
Host: example.com:443

HTTP/1.1 200 Connection Established
```

`200` 之后，双方就在这条 TCP 上直接跑 TLS 握手，代理只做字节搬运，看不到明文。

| 对比项 | 转发代理（HTTP） | 隧道代理（CONNECT） |
|---|---|---|
| 代理能看到 | 完整 URL、请求头、正文 | 只有目标域名、端口和流量特征 |
| 报文处理 | 可改写头、做缓存、做过滤 | 不能改写，纯转发 |
| 端口 | 任意 | 通常只有 443 |
| 典型实现 | Squid 默认模式、mitmproxy 透明模式 | Squid `SSL_ports`、浏览器代理配置、Clash 等客户端 |

这解释了两个常见现象：一是正向代理知道你访问了哪些域名，但看不到页面内容；二是要做 HTTPS 内容审计，必须在客户端装一张自签根证书，让代理完成一次中间人握手——这也是公司上网行为管理软件的工作方式。

## 反向代理：替服务器守门

```
                        ┌──▶ [后端 A: 8081]
[客户端] ──请求──▶ [反向代理] ──┼──▶ [后端 B: 8082]
                        └──▶ [静态资源]
```

典型场景：

1. **负载均衡**：一个入口把流量按轮询、最少连接或权重分发给多台后端。
2. **TLS 终止**：证书只装在代理层，后端跑纯 HTTP，运维成本更低。
3. **静态资源与缓存**：代理层直接返回缓存内容，不打扰后端。
4. **安全隔离**：后端只监听内网地址，公网只能打到代理。

Nginx 最小配置：

```nginx
server {
    listen 443 ssl;
    server_name example.com;

    ssl_certificate     /etc/nginx/certs/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/privkey.pem;

    location /api/ {
        proxy_pass http://127.0.0.1:8080/;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        root /var/www/site;
        try_files $uri $uri/ /index.html;
    }
}
```

注意 `proxy_pass http://127.0.0.1:8080/;` 末尾那个斜杠。带斜杠表示把 `location /api/` 这段前缀替换掉再转发，`/api/user` 变成 `/user`；不带斜杠则原样透传，`/api/user` 还是 `/api/user`。这一处斜杠是反代配置里最常见的 bug 来源。

## 反向代理传递的请求头

后端拿到的 `$remote_addr` 是代理的 IP，所以代理必须用请求头把客户端信息带过去。这套约定是行业通用的：

| 请求头 | 含义 | Nginx 写法 |
|---|---|---|
| `Host` | 原始请求的域名 | `$host` |
| `X-Real-IP` | 直连代理的那一跳 IP | `$remote_addr` |
| `X-Forwarded-For` | 完整链路 IP 列表，逗号分隔 | `$proxy_add_x_forwarded_for` |
| `X-Forwarded-Proto` | 原始协议 http / https | `$scheme` |
| `X-Forwarded-Host` | 原始 Host（多层代理时用） | `$host` |
| `X-Forwarded-Port` | 原始端口 | `$server_port` |

`X-Forwarded-For` 是逐跳追加的：第一层代理写入真实 IP，第二层代理在后面再拼一个，最终形如 `203.0.113.7, 10.0.0.5`。它**可以被客户端伪造**——客户端自己先带一个假的 `X-Forwarded-For`，第一层代理会原样保留再加自己的值。所以后端取「第一个值」是危险的，应该按可信代理层数从右往左取，或者用 Nginx 的 realip 模块统一处理：

```nginx
set_real_ip_from 10.0.0.0/8;      # 只信任内网代理层写入的值
real_ip_header   X-Forwarded-For;
real_ip_recursive on;
```

## 负载均衡：反向代理最核心的职责

把请求分给哪台后端，取决于调度策略。常见几种：

| 策略 | 做法 | 适用 | 代价 |
|---|---|---|---|
| 轮询 `round-robin` | 按顺序轮流分配 | 后端同构、请求耗时接近 | 慢请求会让某台积压 |
| 加权轮询 `weight` | 按权重比例分配 | 机器配置不同 | 权重需要人工维护 |
| 最少连接 `least_conn` | 选活跃连接最少的一台 | 请求耗时差异大 | 代理层要维护状态 |
| IP 哈希 `ip_hash` | 同 IP 固定落到同一台 | 老系统需要会话保持 | 扩缩容后映射变化，负载不均 |
| 一致性哈希 | 按 URL 或参数哈希 | 提高缓存命中率 | 需额外模块或 `hash` 指令 |

```nginx
upstream app_backend {
    least_conn;
    server 10.0.0.11:8080                      max_fails=3 fail_timeout=30s;
    server 10.0.0.12:8080 weight=2             max_fails=3 fail_timeout=30s;
    server 10.0.0.13:8080 backup;
    keepalive 32;
}
```

`max_fails` 与 `fail_timeout` 构成**被动健康检查**：30 秒内失败 3 次就把节点摘掉 30 秒。`backup` 是兜底节点，正常时不接流量。需要注意开源版 Nginx 只有被动检查——它不会主动去探 `/healthz`，要主动探测得用 Nginx Plus、OpenResty 或者外部探活脚本配合 DNS 服务发现。

## 长连接与超时：反代最容易踩的坑

Nginx 默认对上游使用 HTTP/1.0，并且**不保持连接**，每个请求都要重新建一次 TCP。高 QPS 下这会堆出大量 `TIME_WAIT`，也让后端白白多付握手开销。开启上游长连接要三件事同时做到：`upstream` 里声明 `keepalive`；`location` 里把 `proxy_http_version` 提到 1.1；并且把 `Connection` 头清空（Nginx 默认会往上游发 `Connection: close`）。

```nginx
location /api/ {
    proxy_pass http://app_backend/;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_connect_timeout 3s;
    proxy_send_timeout    30s;
    proxy_read_timeout    30s;
}
```

三个超时语义不同：`proxy_connect_timeout` 是连上游的超时，`proxy_send_timeout` 是两次写之间允许的间隔，`proxy_read_timeout` 是两次读之间允许的间隔。`read` 设太小，慢接口会被打成 504；设太大，上游卡死时连接长时间挂住不释放，雪崩时更难恢复。

## 502 与 504 的排查顺序

两者都写着「网关错误」，但成因完全不同：**502 是上游给的回答不对劲或根本连不上，504 是等太久没等到。**

1. 看错误日志，日志里的措辞会直接告诉你原因：

```bash
tail -f /var/log/nginx/error.log
nginx -t
```

   - `connect() failed (111: Connection refused) while connecting to upstream` → 后端没启动，或者端口/地址写错了。
   - `upstream prematurely closed connection` → 后端主动断开，常见于后端 keepalive 超时比代理短、请求体超过后端限制、进程崩溃。
   - `upstream timed out (110: Connection timed out)` → 504，去查后端为什么慢。

2. 绕过代理直连后端，把「代理问题」和「应用问题」切开：

```bash
curl -sv http://10.0.0.11:8080/api/health
```

3. 确认后端监听的地址和端口：

```bash
ss -ltnp | grep 8080
```

   如果后端只监听 `127.0.0.1`，那代理（尤其跑在容器或另一台机器上时）自然打不进去，改成 `0.0.0.0` 才行。

4. 服务器本地如果开了 SELinux，Nginx 默认不允许主动向外建连，需要 `setsebool -P httpd_can_network_connect 1`。

## 容易混淆的三种情况

**透明代理**：客户端没有配置，但流量被网络层劫持到代理。它既可以做正向代理的事（网关审计），也可以做反向代理的事（CDN 边缘节点），关键是「客户端是否知情」。

**网关**：通常指七层入口（如 API Gateway），职责更重——鉴权、限流、路由、协议转换，是反向代理的超集。

**NAT**：工作在网络层（IP + 端口映射），不解析 HTTP 内容。家用路由器做的端口转发是 NAT，不是反向代理。

## 面试里的高频追问

- **反向代理怎么拿到客户端真实 IP？** 靠 `X-Forwarded-For` 请求头逐跳追加；注意这个头可以被客户端伪造，必须只信任自己代理层写入的那一段（Nginx 的 `set_real_ip_from`）。
- **为什么反代之后登录态出问题？** 常见原因是 Cookie 的 `Domain` / `Path` 与入口域名不一致，或者 `X-Forwarded-Proto` 没传导致后端生成了 http 链接。
- **正向代理能做 HTTPS 吗？** `CONNECT` 方法建立隧道后，代理只看得到目标域名和流量特征，看不到加密内容。
- **WebSocket 经过反代为什么握手失败？** 必须显式透传升级头，否则 Nginx 会丢掉 `Upgrade`，连接降级成普通 HTTP 请求：

```nginx
proxy_http_version 1.1;
proxy_set_header Upgrade    $http_upgrade;
proxy_set_header Connection "upgrade";
proxy_read_timeout 3600s;   # 要大于心跳间隔，否则空闲时被掐断
```

- **为什么要在反代做 TLS 终止？** 证书集中在一处，续期和套件策略统一；后端跑明文，省掉每台机器的私钥分发。代价是代理到后端这一段是明文，必须靠内网隔离或再加一层 mTLS。

## 参考资料

- RFC 9110 · HTTP Semantics（Section 9.3.6 CONNECT）
- Nginx 官方文档：ngx_http_proxy_module
- Nginx 官方文档：ngx_http_upstream_module
- MDN Web Docs：Proxy server
