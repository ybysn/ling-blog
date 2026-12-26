---
title: 前端缓存：HTTP 缓存、Service Worker 与 CDN
slug: http-cache-and-cdn-frontend
date: 2026-10-23
description: 前端缓存的三层结构：浏览器 HTTP 缓存、Service Worker 可控缓存与 CDN 边缘缓存。讲清各自的命中条件、失效策略，以及发布时的缓存失效难题。
category: 前端开发
tags: [缓存, Service Worker, 前端性能]
---

一个 JS 文件的请求在抵达网络之前，先要过两道本地的关：注册过的代理脚本拦一道，浏览器自己的响应缓存拦一道，都没留住才轮到网络与离用户最近的边缘节点。谁先谁后弄混了，排查「改了没生效」就会一直在原地打转。而真正的坎从来不在命中，在作废——命中率低只是慢一点，作废出岔子就是事故。文章逐层交代命中条件、发版时如何让旧副本立刻退场，以及私有数据与共享缓存相处时的边界。

## 三层缓存各自在哪一层

一次静态资源请求，从发起 DNS 查询到拿到字节，中间会经过很多缓存。前端能直接控制的主要是三层：

| 层 | 位置 | 由谁控制 | 典型命中时间 |
|---|---|---|---|
| HTTP 缓存 | 浏览器 | `Cache-Control`、`ETag` 等响应头 | 几毫秒 |
| Service Worker 缓存 | 浏览器，可编程 | JS 代码（`caches` API） | 几毫秒 |
| CDN 边缘缓存 | 服务商节点 | CDN 配置 + 源站响应头 | 十几到几十毫秒 |

三层的执行顺序是：Service Worker 优先（如果注册了且 `fetch` 事件拦截了请求），然后才是 HTTP 缓存，都没命中才到网络，最后是 CDN 回源。理解顺序很关键——很多「缓存不生效」其实是上层拦截把请求改变了。

> 缓存策略的难点从来不是「怎么命中」，而是「怎么失效」。能命中只是性能问题，不能失效就是线上事故。

## HTTP 缓存：强缓存与协商缓存

强缓存由 `Cache-Control` 决定，命中时浏览器直接使用本地副本，不发请求：

| 指令 | 含义 |
|---|---|
| `max-age=31536000` | 一年内直接使用本地副本 |
| `no-cache` | 可以缓存，但每次都要向服务器确认 |
| `no-store` | 不缓存，也不写入磁盘 |
| `public` / `private` | 是否允许 CDN 等共享缓存 |
| `immutable` | 有效期内不校验，避免刷新时发条件请求 |

协商缓存由 `ETag` / `Last-Modified` 配合条件请求头完成：`If-None-Match` 命中则返回 `304`，响应体为空，省流量但仍有一次往返。

```bash
# 观察缓存相关响应头与状态码
curl -sI https://example.com/app.3f2a1c.js | grep -iE 'cache-control|etag|age|expires'
# 带条件请求验证 ETag 是否命中
curl -sI -H 'If-None-Match: "abc123"' https://example.com/app.3f2a1c.js | head -1
```

工程上最常见的组合是「内容哈希 + 长期强缓存」：文件名带哈希的静态资源设 `max-age=31536000, immutable`，HTML 设 `no-cache`。HTML 不缓存，所以每次都能拿到最新的资源引用；资源名变了，浏览器自然拿到新文件。这样既不需要手动清缓存，也能做到发版即时生效。

## Service Worker：可编程的缓存层

Service Worker 是一个独立线程的代理脚本，能拦截其作用域内的所有 `fetch`，决定「从缓存返回还是走网络」。它带来两个 HTTP 缓存做不到的能力：**离线可用**和**自定义缓存策略**。

```js
// sw.js：预缓存外壳，静态资源走缓存优先，接口走网络优先
const CACHE = 'shell-v3';
const SHELL = ['/', '/offline.html', '/assets/app.js', '/assets/app.css'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL))
  );
  self.skipWaiting(); // 立刻激活，不等旧页面关闭
});

self.addEventListener('activate', (event) => {
  // 清掉旧版本缓存，避免磁盘无限增长
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request))
  );
});
```

几个容易踩的点：

- **`skipWaiting` 的副作用**：新 SW 立刻接管页面，但已经加载的页面里的旧代码还在跑，两者版本不一致可能出现状态错乱。更稳的做法是让新 SW 等待，通过 `postMessage` 提示用户刷新。
- **缓存版本号必须手动维护**：`CACHE` 名字不变，旧资源就一直被复用。这个常量是唯一的失效开关。
- **`fetch` 里漏了 `return`**：不调用 `respondWith` 的请求走默认网络流程，不会命中缓存。
- **拦截范围**：只拦截同源 GET，跨域请求默认不处理，否则容易把第三方接口缓存坏。

> Service Worker 的缓存是「你自己写的缓存」，命中率取决于策略设计，也取决于你愿不愿意承担失效逻辑。没有明确离线需求时，它带来的复杂度往往大于收益。

## CDN 边缘缓存

CDN 把资源缓存在离用户近的节点，减少回源往返。前端能影响的部分主要是响应头：`Cache-Control: public, max-age=...` 决定边缘节点能缓存多久；`s-maxage` 专门针对共享缓存，会覆盖 `max-age`。

发布时最典型的坑是「边缘缓存住旧 HTML」：源站已经更新，边缘节点还在返回旧版本，用户看到的是旧页面。处理方式有三种：

1. **HTML 不缓存**（`Cache-Control: no-store` 或 `s-maxage=0`），每次回源；
2. **资源带内容哈希**，改哈希即失效；
3. **主动刷新**：发版后调用 CDN 的刷新接口清掉指定路径。

## 发布时如何让缓存立刻失效

把这三层串起来，一套可用的发版策略是：

- HTML：`Cache-Control: no-cache`，每次协商，保证拿到最新引用；
- 带哈希的 JS / CSS：`max-age=31536000, immutable`，永久缓存；
- 接口数据：按业务设置短 `max-age` 或 `no-store`，避免缓存住用户私有数据；
- Service Worker：靠 `CACHE` 版本号 + 清理旧缓存，配合 `skipWaiting` 与提示刷新。

## 协商缓存的细节

`ETag` 有两种形式：强校验 `"abc123"` 和弱校验 `W/"abc123"`。强校验要求字节级完全一致，适合静态资源；弱校验只要求语义等价，压缩、转码后内容可能不同但语义相同，适合动态内容。CDN 在压缩或改写响应时经常会自动把 ETag 变成弱校验，这是正常行为。

`Last-Modified` 的精度是秒级，而且无法区分「内容变了又变回来」的情况，所以现代做法是优先用 `ETag`，`Last-Modified` 作为兜底。如果服务端两个都返回，浏览器会同时带上 `If-None-Match` 和 `If-Modified-Since`，服务器必须先校验 `ETag`。

还有一个容易忽略的点：**协商缓存的 `304` 会刷新本地副本的元数据**，包括新的 `Cache-Control`。这意味着你可以先用一个短的 `max-age` 让内容快速生效，再通过 `304` 把 `max-age` 拉长，实现「渐进式延长缓存时间」的发布策略。

## 缓存与鉴权

带 `Authorization` 头的请求，`Cache-Control: public` 会让共享缓存（CDN、代理）缓存住用户私有响应，造成越权读取。规范里对这类响应有约束，但工程上不能依赖实现：

- 用户私有数据用 `Cache-Control: private, no-store`；
- 必须缓存的私有数据，在 CDN 配置里关闭对带 `Authorization` 请求的缓存，或者加上 `Vary: Authorization`；
- 区分不同用户的响应靠 URL 而不是 Cookie，避免同一个 URL 对不同用户返回不同内容。

## 缓存策略的选择

Service Worker 里常见的几种策略，适用场景差别很大：

| 策略 | 做法 | 适合 | 风险 |
|---|---|---|---|
| Cache First | 先查缓存，命中就返回 | 带哈希的静态资源、字体 | 缓存永不更新，必须靠版本号 |
| Network First | 先走网络，失败再用缓存 | 接口数据、HTML | 弱网时首屏更慢 |
| Stale While Revalidate | 立刻返回缓存，后台更新 | 不敏感的列表数据 | 用户看到的是上一版数据 |
| Network Only | 不缓存 | 支付、鉴权接口 | 无 |
| Cache Only | 只查缓存 | 预缓存的外壳资源 | 未命中直接失败 |

选择策略时问两个问题：这个资源过期了会怎样？这个资源拿不到会怎样？前者严重就用 Network First，后者严重（比如离线页面）就用 Cache First。

## 常见坑

- **`no-cache` 与 `no-store` 搞混**：`no-cache` 是「缓存但要验证」，`no-store` 才是「完全不缓存」。把登录后的接口设成 `no-cache` 是安全的，设成 `max-age=3600` 才是事故。
- **用 `Expires` 代替 `Cache-Control`**：`Expires` 依赖客户端时钟，时区或时间不准就会出错。
- **`Vary` 头缺失**：同一个 URL 对不同 `Accept-Encoding`、不同语言返回不同内容时，没写 `Vary` 会让缓存串味。
- **`max-age` 与 `immutable` 用在 HTML 上**：用户会长时间停留在旧版本，刷新也没用。
- **Service Worker 调试困难**：改完 SW 要 DevTools 里 Unregister + 清 Cache Storage，或者用 Application 面板的 Update on reload。
- **忽略 `Age` 头**：判断 CDN 命中与否要看 `X-Cache`、`Age` 这些头，光看状态码看不出来。

## 参考资料

- MDN：HTTP 缓存（Cache-Control、ETag、Vary 的完整说明）
- Google web.dev：HTTP caching、Service Worker 缓存策略
- Workbox 文档：预缓存与运行时缓存的策略（Cache First、Network First、Stale While Revalidate）
- RFC 9111：HTTP Caching
