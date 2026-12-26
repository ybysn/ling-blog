---
title: 跨域与 CORS：浏览器的同源策略到底拦了什么
slug: cors-explained
date: 2026-11-08
description: 同源策略拦的是读取而不是发送。讲清简单请求、预检、凭证模式与报错定位方法，附 Nginx 与 Express 配置。
category: 网络与协议
tags: [CORS, 浏览器, HTTP]
---

请求明明已经落库，浏览器控制台却弹出一条跨域报错，前端于是当成失败处理——这类误判的根源在于：同源策略拦的是 JS 能不能读取响应，而不是请求有没有发出去。弄清这一点，再看简单请求与预检请求的分界、响应头速查、携带 Cookie 的三个前提，报错就不再像随机事件。这一篇附了 Nginx 与 Express 的配置示例，也给出一条定位报错的排查顺序，并澄清几个常被误算到 CORS 头上的问题。读完还能记住那条边界：它只在浏览器里生效，不能当鉴权手段。

## 同源的定义

同源 = 协议、域名、端口三者完全相同。`https://a.com:443` 和 `https://a.com` 是同源（默认端口可以省略），但 `http://a.com` 与 `https://a.com` 不同源，`https://a.com` 与 `https://api.a.com` 也不同源。

注意几个容易被忽略的细节：

- `http://localhost:3000` 与 `http://127.0.0.1:3000` **不同源**，虽然指向同一台机器；
- 端口不同就不同源，`http://localhost:3000` 和 `http://localhost:8080` 是跨域；
- 同源判断发生在**浏览器端**，跟服务器在哪无关。

## 拦的是「读」，不是「发」

这是理解 CORS 的第一关键点。同源策略限制的是 **JS 能否读取响应内容**，而不是请求有没有被发出去。

```
页面 https://a.com  ──fetch──▶  https://b.com/api
                                   │
                                   │ 请求已经到达服务器并执行了
                                   ▼
                          响应被浏览器拦下，JS 拿不到
```

后果很直接：一个 `POST` 请求可能已经成功写入了数据库，但浏览器报 CORS 错误，前端以为失败了。所以**不能用「有没有 CORS 报错」判断请求是否生效**，要看服务端日志或改用 `no-cors` 模式验证。

同源策略保护的是三样东西：DOM 访问、Cookie/LocalStorage 等存储、以及**响应内容的读取**。`<img>`、`<script>`、`<link>` 这些标签加载的跨域资源可以正常显示和执行，因为它们本来就不需要 JS 去读内容——这正是 JSONP 用 `<script>` 绕过同源策略的原理。

## 简单请求与预检请求

浏览器把跨域请求分成两类。满足全部条件的算**简单请求**：

| 条件 | 要求 |
|---|---|
| 方法 | 只能是 `GET`、`HEAD`、`POST` |
| 头部 | 只能是 CORS 安全头（`Accept`、`Accept-Language`、`Content-Language`、`Content-Type` 等少数几个） |
| `Content-Type` | 只能是 `application/x-www-form-urlencoded`、`multipart/form-data`、`text/plain` |

不满足的就是**预检请求**，浏览器先发一个 `OPTIONS` 问服务器「我能不能这么发」：

```
OPTIONS /api/users HTTP/1.1
Origin: https://a.com
Access-Control-Request-Method: PUT
Access-Control-Request-Headers: content-type, x-token
```

服务器回：

```
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: https://a.com
Access-Control-Allow-Methods: GET, POST, PUT, DELETE
Access-Control-Allow-Headers: content-type, x-token
Access-Control-Max-Age: 600
```

`Access-Control-Max-Age` 让浏览器在指定秒数内复用预检结果，不重复发 `OPTIONS`。不设的话浏览器会用默认值（各浏览器不同，Chrome 大约 5 秒），等于每个非简单请求都要多一次往返。

这里有个实践要点：**`Content-Type: application/json` 会触发预检**，因为 `application/json` 不在简单请求允许的三种类型里。这就是「为什么我的 POST 多了一个 OPTIONS」的标准答案。

## 响应头速查

| 响应头 | 作用 |
|---|---|
| `Access-Control-Allow-Origin` | 允许的来源，可以是 `*` 或具体值；**不能是列表** |
| `Access-Control-Allow-Credentials` | `true` 时允许携带 Cookie |
| `Access-Control-Allow-Methods` | 预检响应的允许方法 |
| `Access-Control-Allow-Headers` | 预检响应的允许请求头 |
| `Access-Control-Expose-Headers` | 允许 JS 读取的响应头，默认只有安全列表里的那几个 |
| `Access-Control-Max-Age` | 预检缓存时间 |

**`Allow-Origin` 不支持多个值**。写成 `Access-Control-Allow-Origin: https://a.com, https://b.com` 会被浏览器判定为非法，直接报错。多来源必须由服务端读取 `Origin` 头做白名单校验后回显一个具体值。

## 携带 Cookie 的三个前提

用 `credentials: 'include'`（或 axios 的 `withCredentials: true`）时，必须同时满足：

1. 服务端返回 `Access-Control-Allow-Credentials: true`；
2. `Access-Control-Allow-Origin` **必须是具体来源**，用 `*` 会直接被拒；
3. Cookie 自身的属性正确：如果前后端是不同站点，`SameSite` 必须是 `None` 且带 `Secure`，否则浏览器压根不发这个 Cookie。

第三条经常是「CORS 配置看着都对但还是没带 Cookie」的原因——问题在 Cookie 的 `SameSite`，不在 CORS。

## 配置示例

Nginx 版本（来源白名单用 map 实现，避免手写多份 if）：

```nginx
map $http_origin $cors_origin {
    default "";
    "~^https://(a|b)\.example\.com$" $http_origin;
    "~^http://localhost:3000$"       $http_origin;
}

server {
    location /api/ {
        add_header Access-Control-Allow-Origin      $cors_origin always;
        add_header Access-Control-Allow-Credentials "true" always;
        add_header Access-Control-Allow-Methods     "GET, POST, PUT, DELETE, OPTIONS" always;
        add_header Access-Control-Allow-Headers     "content-type, authorization, x-token" always;
        add_header Access-Control-Max-Age           "600" always;
        add_header Vary Origin always;

        if ($request_method = OPTIONS) {
            return 204;
        }

        proxy_pass http://127.0.0.1:8080;
    }
}
```

`always` 不能省：不加的话 Nginx 只对 2xx/3xx 加这些头，一旦后端返回 401/500，浏览器就看不到 CORS 头，报出的错误会误导你去查权限而不是跨域。`Vary: Origin` 也不能省，否则 CDN 会把给 a.example.com 的响应缓存下来发给 b.example.com。

Express 版本：

```js
import cors from 'cors';

const whitelist = ['https://a.example.com', 'https://b.example.com'];

app.use(cors({
  origin: (origin, cb) => {
    // 同源请求或服务端调用时 origin 为 undefined
    if (!origin || whitelist.includes(origin)) return cb(null, true);
    cb(new Error(`origin not allowed: ${origin}`));
  },
  credentials: true,
  maxAge: 600,
}));
```

## 定位 CORS 报错的顺序

1. **看请求有没有发出去**：Network 面板里有记录说明请求已发出，问题在响应头；没有记录说明是浏览器在预检阶段就拒了。
2. **看是不是 401/403**：认证失败会让响应缺少 CORS 头，浏览器显示的却永远是 CORS 错误。先修认证。
3. **看预检响应**：`OPTIONS` 返回 204 还是 404/405？很多框架的路由没注册 `OPTIONS`，或者反向代理把 `OPTIONS` 拦掉了。
4. **看 `Allow-Origin` 是否精确匹配**：末尾多一个斜杠、`http` 写成 `https`、带端口与否，都会导致不匹配。
5. **看是否带凭证**：带 Cookie 时 `*` 无效，必须回显具体来源。

## 不用 CORS 的几条路

CORS 不是唯一方案，很多时候是「改架构比改配置更划算」：

| 方案 | 做法 | 适用与代价 |
|---|---|---|
| 同源反向代理 | 前端请求自己的域名 `/api`，由 Nginx 转发到后端 | **最推荐**。前后端同源，不需要任何 CORS 配置，Cookie 也不用处理 `SameSite` |
| JSONP | 用 `<script>` 加载，服务端返回 `callback(data)` | 只支持 GET，有 XSS 风险，只适合遗留系统 |
| `postMessage` | iframe 之间跨源通信 | 需要双方都埋代码，适合嵌入式组件 |
| WebSocket | 不受同源策略约束（但服务端要校验 `Origin`） | 双向实时场景，不算通用方案 |

「同源反向代理」值得展开：本地开发用 Vite 的 `server.proxy`，线上用 Nginx 把 `/api` 转到后端服务。这样浏览器看到的所有请求都是同源的，CORS 相关的问题一次性消失。代价是后端拿不到真实客户端 IP，需要靠 `X-Forwarded-For` 传递，并且要让后端只在信任代理层时才采信这个头。

如果必须跨源（比如多个独立部署的子系统共用一个后端），那就老老实实配 CORS，别用 `*` 图省事。

## 与 CORS 无关但常被误认的几件事

排查跨域问题时，有几类错误长得像 CORS 但完全不是：

| 现象 | 真实原因 | 排查点 |
|---|---|---|
| 混合内容被拦（Mixed Content） | HTTPS 页面请求了 HTTP 资源 | Console 里会明确写 Mixed Content，与 CORS 无关 |
| `net::ERR_NAME_NOT_RESOLVED` | DNS 解析失败 | `dig` / `nslookup` 验证域名 |
| Cookie 没带上 | `SameSite` 属性或域名不匹配 | Application → Cookies 里看实际属性 |
| 302 重定向后报 CORS | 重定向目标不允许该 `Origin`，且重定向会丢失部分头 | 服务端别把 API 重定向到别的域名 |
| `preflight response is not successful` | `OPTIONS` 返回了 4xx | 单独用 curl 打一次 `OPTIONS` 看状态码 |

最后一条要特别说：**浏览器只把预检响应的状态码当作能否继续的依据**。如果 `OPTIONS` 返回 405（很多框架默认不给 `OPTIONS` 注册路由），浏览器不会退回简单请求，而是直接失败。

## 常见坑

- **以为 CORS 是安全机制**：它只在浏览器里生效，`curl` 和 Postman 完全不受影响。真正要防越权，必须在服务端做鉴权，不能靠 CORS 挡。
- **用 `*` 又开凭证**：规范明确禁止，浏览器直接拒绝。
- **`Allow-Headers` 漏了自定义头**：前端加了 `x-token`，预检请求里带了，服务端没列出来就会被拒。
- **默认拿不到自定义响应头**：想读 `X-Request-Id`、`Content-Disposition` 必须写 `Access-Control-Expose-Headers`，否则 JS 里 `headers.get()` 返回 `null`。
- **代理层把 `Origin` 头丢了**：某些网关会剥离 `Origin`，后端白名单校验拿不到值，导致所有来源被拒。

## 参考资料

- Fetch Standard（WHATWG）· CORS protocol
- RFC 9110 · HTTP Semantics
- MDN Web Docs：Cross-Origin Resource Sharing (CORS)
- MDN Web Docs：Same-origin policy
