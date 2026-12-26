---
title: 同源策略、CORS 与 CSP
slug: browser-security-sop-csp
date: 2026-10-16
description: 同源策略限制的是读取而非发送。讲清源的构成、CORS 的预检与凭证规则、CSP 的指令与绕过风险，以及 XSS 防护中两者各自负责的部分。
category: 前端开发
tags: [浏览器安全, 同源策略, CSP]
---

跨源请求其实发出去了，服务器也已经处理过，只是响应被浏览器扣在脚本之外——同源策略拦的是读取，不是发送。这个区别决定了它能防什么、防不住什么。这篇先界定源的构成，再讲 CORS 的预检与凭证规则、CSP 的指令与 nonce 用法，以及为什么表单提交、img 标签和 script 标签发起的跨站请求根本不受 CORS 约束，CSRF 还得靠 SameSite 与 Token。

## 同源的定义

源（origin）由三元组决定：协议 + 主机 + 端口。三者有任何一项不同就是跨源。

| URL A | URL B | 是否同源 | 原因 |
|---|---|---|---|
| `https://a.com/x` | `https://a.com/y` | 是 | 路径不同不影响源 |
| `https://a.com` | `http://a.com` | 否 | 协议不同 |
| `https://a.com` | `https://a.com:8443` | 否 | 端口不同 |
| `https://a.com` | `https://sub.a.com` | 否 | 主机不同 |
| `https://a.com` | `https://a.com`（默认端口 443） | 是 | 显式 443 与默认端口等价 |

同源策略是浏览器的沙箱边界：它限制跨源的脚本读取响应内容、访问 DOM、读写特定的存储。它的目的是隔离来自不同信任域的内容——你访问一个网页，页面里的广告脚本不应该能读到你另一个站点的订单数据。

## 同源策略拦的是读取

最容易误解的一点：**跨源请求可以发出，只是响应读不到**。浏览器允许 `fetch` 到任意源，请求确实到了服务器，服务器也确实处理了；只是如果没有 CORS 许可，浏览器不会把响应交给页面脚本。

```js
// 这个请求会发出去（服务器可能已经收到并处理），
// 但页面拿到的是一个 TypeError，读不到 body
fetch('https://api.example.com/orders')
  .then((res) => res.json())
  .catch((err) => console.error(err)); // 报错信息通常是模糊的 "Failed to fetch"
```

这个设计有个直接后果：跨源的写操作（POST 表单、`<img src>` 的 GET）即使被拦截，服务端也已经执行了。所以防止 CSRF 不能只靠同源策略，要靠 CSRF Token、`SameSite` Cookie、校验 `Origin` 头。

> 同源策略是浏览器对页面的约束，不是服务器的防线。服务端要假设任何请求都可能来自任意源，并自己校验身份与来源。

## CORS 的两种请求

CORS 通过响应头授权跨源访问。它把请求分成两类：

- **简单请求**：方法为 GET / HEAD / POST，且 `Content-Type` 是 `application/x-www-form-urlencoded`、`multipart/form-data`、`text/plain` 之一，没有自定义头。直接发请求，响应里带 `Access-Control-Allow-Origin` 即可。
- **需要预检的请求**：其他方法（PUT、DELETE、PATCH）、`application/json`、自定义头，会先发一个 `OPTIONS` 预检，服务器返回允许的方法与头，才发真实请求。

```js
// 简单请求：直接发送
await fetch('https://api.example.com/items', {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain' }, // 简单请求允许的 Content-Type
  body: JSON.stringify({ id: 1 }),
});

// 需要预检：application/json 与自定义头都会触发 OPTIONS
await fetch('https://api.example.com/items', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  },
  body: JSON.stringify({ id: 1 }),
});
```

服务端需要返回的关键响应头：

| 响应头 | 作用 |
|---|---|
| `Access-Control-Allow-Origin` | 允许的源，或 `*`（不能与凭证模式同时使用） |
| `Access-Control-Allow-Methods` | 预检时允许的方法 |
| `Access-Control-Allow-Headers` | 预检时允许的请求头 |
| `Access-Control-Allow-Credentials` | 是否允许携带 Cookie，为 `true` 时源不能是 `*` |
| `Access-Control-Max-Age` | 预检结果缓存时长，减少 OPTIONS 次数 |

## 凭证模式

携带 Cookie 或 `Authorization` 的请求属于凭证模式，规则更严格：

```js
// 前端必须显式声明 include，且服务端必须指定具体源 + Allow-Credentials
await fetch('https://api.example.com/me', {
  credentials: 'include',
});
```

此时 `Access-Control-Allow-Origin` 不能是 `*`，必须是具体的源；同时 `Access-Control-Allow-Credentials: true` 必须存在。另外，`Set-Cookie` 里的 `SameSite` 属性也会影响：`SameSite=Lax` 的 Cookie 不会在跨站请求中发送，`SameSite=None` 必须同时设 `Secure`。

## CSP：限制页面能加载什么

CSP（内容安全策略）通过响应头或 `<meta>` 声明允许加载的资源来源，是防御 XSS 的最后一道防线：

```
Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-abc123'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https://api.example.com; frame-ancestors 'none'
```


几个关键指令：

| 指令 | 约束对象 |
|---|---|
| `default-src` | 所有类型的兜底 |
| `script-src` | 脚本来源，控制内联脚本是否允许 |
| `style-src` | 样式来源 |
| `img-src` | 图片、图标 |
| `connect-src` | `fetch`、XHR、WebSocket |
| `frame-ancestors` | 谁可以 iframe 嵌入本页（防点击劫持） |

`'unsafe-inline'` 允许内联脚本，等于放弃了 CSP 对 XSS 的主要防护能力。正确做法是用 `'nonce-...'` 给每个响应生成随机值，或者用 `'strict-dynamic'` 让受信任脚本动态加载的脚本也被信任。

```bash
# Nginx 里下发 CSP 头：nonce 需要由后端动态生成，这里演示指令结构
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'nonce-$request_id'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'" always;

# 上线前的过渡：先只报告不拦截，收集违规日志后再收紧
add_header Content-Security-Policy-Report-Only "default-src 'self'; report-uri /csp-report" always;
```

页面里的内联脚本必须带上同一个 nonce 才会执行，服务端渲染模板时要把它写进 `<script nonce="...">` 属性；随机值每次响应都不同，攻击者无法预测。

## CSP 不能解决什么

CSP 限制的是「代码从哪里来」，不是「代码做了什么」。如果允许的来源本身有漏洞（比如 CDN 被投毒、第三方统计脚本被篡改），CSP 不会阻止。它也不能防止 DOM XSS 里已经执行的内联注入（除非禁止 `unsafe-inline`），更不能防止服务端漏洞。

真正的防护是分层的：

- **输出编码**：把用户输入放进 HTML 时转义，这是防 XSS 的根本；
- **CSP**：即使有漏网的注入点，也限制它能加载的脚本；
- **HttpOnly Cookie**：让 XSS 读不到会话凭据；
- **CSRF Token / SameSite**：防止跨站请求伪造；
- **`X-Content-Type-Options: nosniff`**：防止浏览器把上传的文件当脚本执行。

## 本地开发的跨域

前端本地起在 `localhost:3000`，后端在 `localhost:8080`，端口不同即跨源。常见解法有三种，各有适用范围：

1. **后端开 CORS**：开发环境允许 `http://localhost:3000`，生产环境允许真实域名。最直接，但要注意别把开发环境的宽松配置带到线上。
2. **开发服务器代理**：把 `/api` 转发到后端，浏览器看到的请求是同源的。`vite.config.ts` 的 `server.proxy`、Next.js 的 `rewrites` 都属于这一类。代理只对开发生效，线上仍要靠网关或后端 CORS。
3. **同源部署**：前端与接口挂在同一个域名下，用路径区分（`/api/*`）。这是最省心的方案，线上也能避免预检开销。

无论哪种，都要记住浏览器行为与 `curl` 不同：`curl` 不受同源策略约束，能拿到响应不代表浏览器能拿到。

## Cookie 与跨站

Cookie 的发送规则由 `Domain`、`Path`、`SameSite`、`Secure` 共同决定，和 CORS 是两套独立机制：

- `Domain=.a.com` 的 Cookie 会随对 `sub.a.com` 的请求发送，但不会被 `b.com` 发送；
- `SameSite=Lax` 默认值下，跨站的 `POST` 表单不会带上 Cookie，跨站导航的 `GET` 会带上；
- `SameSite=Strict` 完全不带，适合敏感操作；`SameSite=None` 必须配 `Secure`，且依赖第三方 Cookie 被浏览器允许。

CSRF 防护通常组合三者：`SameSite=Lax` 挡住大部分跨站提交、校验 `Origin` / `Referer` 头、对状态变更操作要求 CSRF Token。单靠 CORS 是不够的，因为「表单提交」根本不走 `fetch`，不受 CORS 约束。

> 安全机制要按「攻击者能不能绕过」来评估，而不是按「配置了没有」。CORS 只约束 XHR 与 fetch 的读取，表单、`<img>`、`<script>` 的跨站请求都能发出去。

## 常见坑

- **用 `*` 加 `Allow-Credentials: true`**：规范禁止这种组合，浏览器会直接拒绝。必须指定具体源。
- **预检响应缓存太短**：`Access-Control-Max-Age` 默认很小，频繁 OPTIONS 会拖慢接口。设成几百秒（注意浏览器有上限）。
- **代理转发丢了头**：本地开发用 proxy 转发，代理没有透传 `Origin`，或后端只对某些源返回 CORS 头，表现为「本地正常、线上跨域」。
- **CSP 导致第三方脚本失效**：加入 CSP 后统计、地图、支付 SDK 全部报错，因为它们的域名没有加入白名单，或者它们内部还会加载其他域名。
- **CSP 报告只开不修**：先用 `Content-Security-Policy-Report-Only` 收集违规报告，再逐步收紧，不要一上线就用强制模式。
- **`frame-ancestors` 写在 `<meta>` 里**：这个指令只能通过响应头设置，`<meta>` 无效。

## 参考资料

- MDN：同源策略（Same-origin policy）、跨源资源共享（CORS）
- MDN：内容安全策略（CSP）指令参考
- Fetch Standard：CORS protocol 与预检请求的规范定义
- OWASP：Cross Site Scripting Prevention Cheat Sheet、Content Security Policy Cheat Sheet
