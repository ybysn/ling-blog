---
title: HTTP 缓存机制：强缓存、协商缓存与 ETag
slug: http-caching
date: 2026-11-24
description: 分清强缓存与协商缓存，讲透 Cache-Control 与 ETag 的判定顺序，附 curl 验证方法与常见缓存坑。
category: 网络与协议
tags: [HTTP, 缓存, 性能优化]
---

浏览器命中缓存时并不是只看某一个响应头：它先判断本地副本是否还新鲜，新鲜就直接用，不新鲜才带上条件头去问服务器，得到 304 就继续用旧副本。强缓存管的是要不要发请求，协商缓存管的是发了之后能不能只回一个 304，两道闸门是前后关系。这篇讲 Cache-Control 各指令的优先级、为什么 ETag 比 Last-Modified 更可靠，也给出用 curl 验证的步骤与几个线上事故级误区。

## 缓存的判定顺序

浏览器命中缓存时，并不是看某一个头，而是按顺序做判断。先把流程图记住：

```
有缓存副本？
  ├─ 否 → 直接发请求
  └─ 是 → 是否新鲜（fresh）？
           ├─ 是 → 直接用，不发请求（强缓存）
           └─ 否 → 带条件头发请求问服务器（协商缓存）
                    ├─ 304 Not Modified → 用本地副本
                    └─ 200 OK → 用新响应覆盖本地
```

**强缓存**决定「要不要发请求」，**协商缓存**决定「发了请求能不能只回一个 304」。两者是前后两道闸门，不是二选一。

## 强缓存：Cache-Control

`Cache-Control` 是 HTTP/1.1 的唯一权威字段（`Expires` 是 HTTP/1.0 的遗留，用绝对时间，受客户端时钟影响，现代场景基本不用）。

| 指令 | 含义 |
|---|---|
| `max-age=3600` | 相对过期时间，秒。优先级最高 |
| `s-maxage=600` | 只对共享缓存（CDN、代理）生效，覆盖 `max-age` |
| `no-cache` | **可缓存，但每次用之前必须向源站验证**（走协商缓存） |
| `no-store` | 完全不允许缓存，连磁盘都不写 |
| `private` | 只允许浏览器缓存，CDN 不能存 |
| `public` | 允许任何缓存存 |
| `must-revalidate` | 过期后必须验证，不允许用过期副本 |
| `immutable` | 有效期内不需要验证，刷新也不发请求 |

最容易被误读的是 `no-cache`：它**不是**不缓存，而是「缓存但要验证」。真正禁止缓存的是 `no-store`。这两个混用是线上事故的常见来源——把用户余额接口写成 `no-cache`，CDN 仍然会存一份并反复回源验证，数据不一定实时。

## 协商缓存：ETag 与 Last-Modified

强缓存过期后，浏览器带上验证头去问服务器：

| 响应头 | 请求头 | 说明 |
|---|---|---|
| `ETag` | `If-None-Match` | 内容指纹，如 `"a1b2c3"` 或弱校验 `W/"a1b2c3"` |
| `Last-Modified` | `If-Modified-Since` | 文件最后修改时间，秒级精度 |

服务器比对后：一致返回 `304 Not Modified`（**无响应体**），不一致返回 `200 OK` 加新内容。

**ETag 优于 Last-Modified**，原因有三：

1. 精度只有秒，一秒内的两次修改判断不出来；
2. 文件被 `touch` 改了时间但内容没变，会误判为已更新；
3. 内容没变但时间变了，服务器只能返回 200 全量，浪费带宽。

两者同时存在时，按 RFC 9110 的规定，服务器应优先依据 `If-None-Match`（ETag）判断，`If-Modified-Since` 只在没有 ETag 时才用。

关于 ETag 的强/弱之分：`"abc"` 是强校验，表示字节级完全相同；`W/"abc"` 是弱校验，表示语义等价但字节可能不同（比如 gzip 压缩后）。Nginx 默认对 gzip 响应生成 `W/` 弱 ETag。

## 实践：一套可用的缓存策略

```nginx
# 带 hash 的静态资源，内容变了 URL 就变，可以放心长缓存
location /assets/ {
    root /var/www/site;
    add_header Cache-Control "public, max-age=31536000, immutable";
    etag on;
}

# index.html 不能长缓存，否则用户拿到旧页面引不到新资源
location = /index.html {
    root /var/www/site;
    add_header Cache-Control "no-cache";
}

# 接口：私有数据，浏览器可存但每次验证
location /api/ {
    proxy_pass http://127.0.0.1:8080;
    add_header Cache-Control "private, no-cache";
}
```

核心原则：**HTML 用 `no-cache` + ETag，带指纹的静态资源用 `max-age` 一年 + `immutable`**。这样发布新版本时，用户刷新拿到新 HTML，HTML 里的资源 URL 变了，缓存自然失效，不需要手动清 CDN。

## 浏览器缓存、代理缓存与 Service Worker

同一个响应在链路上可能被存成多份，各自的规则不完全一样：

| 缓存位置 | 是否共享 | 关键指令 | 备注 |
|---|---|---|---|
| 浏览器内存缓存 | 否 | `max-age` | 关闭标签页即失效 |
| 浏览器磁盘缓存 | 否 | `max-age` + ETag | 强缓存主体 |
| 正向代理（公司出口） | 是 | `s-maxage`、`private` | 靠 `Vary` 区分变体 |
| CDN 边缘节点 | 是 | `s-maxage`、`private` | 需主动 purge 或靠 URL 指纹 |
| Service Worker | 否 | 由代码自己实现 | **可以绕过 HTTP 头，完全自定义** |

Service Worker 是个特例：一旦注册了 `fetch` 事件的处理函数，请求走哪条路、要不要用缓存、用哪个副本，全由你的代码决定，`Cache-Control` 不再是唯一权威。排查「改了代码但页面没变」时，如果站点有 SW，先确认是不是它在返回旧副本，而不是 CDN 的问题。这也是 PWA 站点最常见的发布事故：HTTP 层的缓存策略都调对了，卡在 SW 的 `cache-first` 分支上。

## 用 curl 验证

```bash
# 看响应头里的缓存指令
curl -sI https://example.com/assets/app.a1b2c3.js | grep -iE 'cache-control|etag|last-modified'

# 第一次请求，记下 ETag
ETAG=$(curl -sI https://example.com/ | grep -i '^etag' | tr -d '\r' | cut -d' ' -f2)
echo "$ETAG"

# 带条件头请求，期望 304
curl -s -o /dev/null -w '%{http_code}\n' -H "If-None-Match: $ETAG" https://example.com/

# 也可以直接用 --etag-save / --etag-compare
curl -s --etag-save etag.txt -o /dev/null https://example.com/
curl -s --etag-compare etag.txt -o /dev/null -w '%{http_code}\n' https://example.com/
```

浏览器侧看真实命中情况：DevTools → Network，勾选 Size 列，显示 `(disk cache)` 或 `(memory cache)` 表示强缓存命中，`304` 表示协商缓存命中。注意**刷新（F5）**会跳过强缓存只走协商缓存，**Ctrl+F5** 会带上 `no-cache` 强制回源，所以调试时看到的 304 数量并不能反映真实用户的行为。

## 条件请求不止用于读

`If-None-Match` 用在 `GET`/`HEAD` 上是「没变就别发正文」；同一批条件头换到写方法上，语义就变成了**并发控制**：

| 请求头 | 配合方法 | 语义 |
|---|---|---|
| `If-None-Match: *` | `PUT` | 只有资源不存在时才创建，等价于「不允许覆盖」 |
| `If-Match: "abc"` | `PUT`/`DELETE` | 只有当前 ETag 匹配才执行，不匹配返回 `412 Precondition Failed` |
| `If-Unmodified-Since` | `PUT` | 时间维度的乐观锁 |
| `If-Range` | `GET` + `Range` | 断点续传时校验资源是否还是同一个版本 |

`If-Match` 是「乐观锁」的 HTTP 原生实现：两个客户端同时编辑同一份资源，后提交的那个因为 ETag 不匹配拿到 412，由前端提示冲突后重新合并。这比在业务里自己加 `version` 字段更标准，缺点是多数前端框架不会自动带这个头，需要手动处理。

`If-Range` 则解决了断点续传的经典问题：文件在下载过程中被更新了，续传会拼出一个损坏的文件。带上 `If-Range: "abc"` 后，服务端发现版本不符就返回 `200` 全量，客户端自然重下。

## 常见坑

- **`Vary` 忘了写**：CDN 缓存了 gzip 版本却返回给不支持 gzip 的客户端，或者把 `Accept-Language: en` 的响应给了中文用户。凡是按请求头分版本的内容，都必须有对应的 `Vary`。
- **在 CDN 上缓存了带 Cookie 的响应**：`Cache-Control: private` 或 `Set-Cookie` 存在时不该被共享缓存存。共享缓存的默认规则是「请求带 `Authorization` 且响应没有 `public`/`s-maxage`/`must-revalidate` 时不缓存」，别指望它自动兜底。
- **只改 JS 不改文件名**：`max-age=31536000` 加上不带 hash 的文件名，等于把用户永久锁在旧版本上，除了让用户清缓存没有别的办法。
- **用 `Expires` 判断强缓存**：现代实现一律以 `Cache-Control` 为准，`Expires` 只在 `Cache-Control` 缺失时才被参考。
- **304 响应里带了 body**：规范要求 304 不带消息体，某些手写服务端会误加，导致代理把两个响应拼在一起，出现诡异的内容错乱。

## 参考资料

- RFC 9111 · HTTP Caching
- RFC 9110 · HTTP Semantics（Conditional Requests）
- MDN Web Docs：HTTP caching
- Nginx 官方文档：ngx_http_headers_module
