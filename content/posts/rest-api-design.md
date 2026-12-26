---
title: RESTful API 设计规范与实践
slug: rest-api-design
date: 2026-10-22
description: 从资源建模、URL 命名、状态码、分页过滤到错误响应与版本管理，整理一套可直接落地的 REST 设计约定。
category: 工程实践
tags: [REST, API设计, 工程实践]
---

同一个意思，用 GET 加动词还是用 DELETE 加名词路径，客户端猜不出，接口文档也越写越厚。REST 约束里影响最日常的一条是让 URL 只说资源、让方法表达动作，其余的命名、状态码、错误结构都由此推出来。这篇给出可直接落地的约定：复数名词与嵌套层级、别把状态码全写成 200、错误响应该有哪些字段、分页过滤与排序、幂等与并发控制、版本与认证，末尾附一份检查清单。

## REST 的核心是资源，不是 URL

REST 的风格约束里，对日常设计影响最大的是：**用名词表示资源，用 HTTP 方法表示动作**。URL 描述「是什么」，方法描述「做什么」。

```http
GET    /users            列出用户
GET    /users/42         查看某个用户
POST   /users            创建用户
PATCH  /users/42         部分更新
PUT    /users/42         全量替换
DELETE /users/42         删除
```

反例与正例对照：

| 不推荐 | 推荐 | 原因 |
|---|---|---|
| `GET /getUser?id=42` | `GET /users/42` | 动词不该出现在 URL |
| `POST /users/create` | `POST /users` | 创建用集合 + POST |
| `POST /users/42/delete` | `DELETE /users/42` | 删除用 DELETE |
| `GET /users/42/getOrders` | `GET /users/42/orders` | 子资源用嵌套路径 |
| `GET /api/user_list` | `GET /users` | 集合用复数、连字符分隔 |

确实无法映射成 CRUD 的动作（比如「重置密码」「发送验证码」），用动词作子资源是可以接受的：`POST /users/42/reset-password`。不要为了纯粹而扭曲语义。

## URL 与命名约定

- 资源名用**复数名词**、小写、连字符：`/order-items`，不用 `/orderItems` 或 `/order_items`。
- 路径只表达层级，**不要在 URL 里放过滤条件**，过滤用查询参数。
- 层级嵌套不超过两层。`/users/42/orders/7/items` 太深，`/orders/7/items` 更清楚。
- 末尾不加斜杠：`/users` 而不是 `/users/`。

## 状态码：别全都返回 200

状态码是 API 契约的一部分，客户端要靠它判断结果类型。

| 场景 | 状态码 |
|---|---|
| 查询成功 | 200 OK |
| 创建成功并返回资源 | 201 Created + `Location` 头 |
| 异步任务已接受 | 202 Accepted |
| 删除成功且无响应体 | 204 No Content |
| 请求参数不合法 | 400 Bad Request |
| 未认证 | 401 Unauthorized |
| 已认证但无权限 | 403 Forbidden |
| 资源不存在 | 404 Not Found |
| 与当前状态冲突（如重复创建） | 409 Conflict |
| 参数合法但语义无法处理 | 422 Unprocessable Entity |
| 被限流 | 429 Too Many Requests |
| 服务端异常 | 500 Internal Server Error |

最常见的错误是「HTTP 200 + body 里写 `code: 500`」。这让网关、监控、重试策略全部失效：监控看不到错误率，客户端重试逻辑无从判断。

## 错误响应要有结构

RFC 7807（Problem Details for HTTP APIs）定义了一个可直接采用的格式：

```json
{
  "type": "https://api.example.com/problems/validation-error",
  "title": "Validation failed",
  "status": 422,
  "detail": "字段 email 格式不正确",
  "instance": "/users",
  "errors": [
    { "field": "email", "code": "invalid_format", "message": "不是合法邮箱" }
  ]
}
```

要点：`type` 是稳定的错误类型标识（给程序看），`title` 是简短概述，`detail` 是给人看的说明，`errors` 数组给出字段级明细。字段名和机器可读的错误码要稳定，文案可以随版本改。

## 分页、过滤、排序

列表接口必须分页，且**分页方式要选对**。

| 方式 | 参数 | 优点 | 缺点 |
|---|---|---|---|
| 偏移分页 | `?page=2&per_page=20` | 实现简单、可跳页 | 深翻页慢，数据变动时会漏或重复 |
| 游标分页 | `?cursor=xxx&limit=20` | 稳定、深翻页性能好 | 不能跳页 |
| 时间分页 | `?since=2026-10-01T00:00:00Z` | 适合日志流 | 依赖时间单调 |

偏移分页在 `OFFSET 100000` 时会扫描并丢弃 10 万行，MySQL 里这一点很致命。数据量大、需要顺序稳定遍历的场景，用游标分页（把 `(created_at, id)` 编码进 cursor）。

响应里给出可跟随的链接：

```json
{
  "data": [{ "id": 42, "name": "凌" }],
  "pagination": {
    "next_cursor": "eyJpZCI6NDIsImNyZWF0ZWRfYXQiOi4uLn0",
    "has_more": true
  }
}
```

过滤与排序用查询参数，约定统一格式：

```http
GET /orders?status=paid&created_at_gte=2026-10-01&sort=-created_at&fields=id,status,total
```

- 比较操作统一用后缀：`_gte`、`_lte`、`_like`。
- 排序用 `-` 前缀表示降序。
- `fields` 做稀疏字段集，避免返回一堆用不上的字段。

## 幂等与并发控制

POST 在超时后重试可能造成重复下单。解决办法是幂等键：

```http
POST /orders
Idempotency-Key: 8f1c2a9e-6d1b-4c2e-9a44-1b7d3f0c9e21
```

服务端把 key 与结果关联存一段时间（比如 24 小时），重复请求直接返回第一次的结果。

并发更新用乐观锁，客户端回传版本号或 ETag：

```http
GET /products/42
ETag: "v7"

PATCH /products/42
If-Match: "v7"
```

版本不匹配返回 412 Precondition Failed，避免两个编辑者互相覆盖。

## 版本管理

把版本放在 URL 路径里是最常见也最省事的做法：`/v1/users`。备选方案是自定义请求头或媒体类型协商（`Accept: application/vnd.example.v2+json`），更符合 REST 理念但调试麻烦。

关键不是用哪种，而是：

- **只有破坏性变更才升版本**：删字段、改字段类型、改语义。加可选字段、加接口不算破坏。
- 老版本要有明确的弃用时间表，用 `Sunset` 响应头标注下线日期。
- 版本号不要无限膨胀，`v1` 用两年就够说明维护得好。

## 认证、限流与跨域

这三件事在规范里经常被写进「其它」，但它们直接决定 API 能不能安全地被调用。

**认证**：无状态的 REST API 主流是 Bearer Token（通常是 JWT）。

```http
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

不要用查询参数传令牌（`?token=xxx`），令牌会进入访问日志、浏览器历史和 Referer 头。JWT 里的 `exp`、`iss`、`aud` 必须校验，且要注意默认不校验签名算法，需显式指定允许的算法。

**限流**：用 `429` 加响应头告诉客户端何时可以重试。

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 30
X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1793260800
```

限流维度要按接口区分：读接口可以松，登录、发短信这类接口必须严格，否则会被用来刷资源。

**跨域**：浏览器的预检请求（`OPTIONS`）由 CORS 规则控制。几个常见错误配置：

- `Access-Control-Allow-Origin: *` 和 `Allow-Credentials: true` 不能同时用，浏览器会拒绝。
- 预检结果要缓存，用 `Access-Control-Max-Age`，否则每个请求都多一次往返。
- 自定义头（如 `X-Request-Id`）必须在 `Allow-Headers` 里列出，否则预检失败。

## 文档与契约

接口文档不该靠手写，它会和实现漂移。三种常见做法：

| 做法 | 说明 |
|---|---|
| 代码优先 | 用注解生成 OpenAPI，如 FastAPI、springdoc |
| 契约优先 | 先写 OpenAPI，再生成服务端骨架与客户端 |
| 混合 | 手写 OpenAPI 作为契约，CI 里做校验与 diff |

无论哪种，CI 里加一个「OpenAPI 与实现是否一致」的检查很有价值。破坏性变更（删字段、改类型、加必填参数）在 diff 阶段就应被标出来，而不是等到调用方报错。

## 批量操作与长任务

批量接口不要设计成「循环调 N 次单条接口」，那既慢又容易中途失败留下脏数据。两种常见形态：

| 形态 | 接口 | 适用 |
|---|---|---|
| 批量同步 | `POST /users/batch` 传数组，返回逐条结果 | 数据量小、要求全部成功或全部失败 |
| 批量异步 | `POST /users/import` 返回 202 + 任务 ID | 数据量大、耗时超过几秒 |

异步接口的标准流程是提交后拿任务 ID，再轮询状态与结果：

```http
POST /users/import
-> 202 Accepted
   Location: /tasks/9f3c

GET /tasks/9f3c
-> 200 OK
   {"id":"9f3c","status":"running","progress":0.42}

GET /tasks/9f3c/result
-> 200 OK
   {"succeeded":420,"failed":3,"errors":[{"index":17,"reason":"duplicate email"}]}
```

要点：异步任务必须能查进度、查结果、能取消；状态字段用有限枚举（`pending`、`running`、`succeeded`、`failed`、`cancelled`），不要用自由文本。批量写入的响应要返回**逐条结果**而不是笼统的成功，部分失败时用 `207 Multi-Status` 或 200 加结果数组，保证调用方知道哪几条失败、为什么失败。

## 一份检查清单

| 检查项 | 要求 |
|---|---|
| URL 是名词复数 | `/users`，无动词 |
| 方法语义正确 | GET 幂等且无副作用 |
| 状态码准确 | 不出现「200 + 业务错误码」 |
| 错误体结构化 | 有 `type`、`title`、`status`、`detail` |
| 列表有分页 | 返回 `next_cursor` 或 `page` |
| 支持稀疏字段 | `fields` 参数 |
| 时间用 UTC | ISO 8601 带时区，如 `2026-10-22T08:00:00Z` |
| ID 类型一致 | 不要一会儿数字一会儿字符串 |
| 写接口考虑幂等 | `Idempotency-Key` 或 PUT |
| 有 OpenAPI 描述 | 与实现同步，可作为契约测试来源 |

## 参考资料

- RFC 9110：HTTP Semantics
- RFC 7807：Problem Details for HTTP APIs
- RFC 8594：The Sunset HTTP Header Field
- Google API Design Guide、Microsoft REST API Guidelines
