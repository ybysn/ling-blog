---
title: OAuth 2.0 与 OIDC：授权与认证的区别
slug: oauth2-oidc
date: 2026-09-10
description: OAuth 2.0 管授权，OIDC 管认证。四个角色、四种流程、两种 token 的差别与 PKCE 等要点。
category: 信息安全
tags: [OAuth, 认证, 安全]
seeAlso: [jwt-attacks-and-best-practice, password-storage, tls-pitfalls-cert-validation, hash-and-hmac]
aliases: [OAuth 2.0, OIDC, OpenID Connect]
---

一个应用拿到了访问令牌，并不等于它知道用户是谁——这两件事被混着讲了很多年。前者只回答「能不能访问」，至于「你是谁」，需要另一层协议补上。这篇先分清授权与认证，再列清四个角色与四种流程的适用场景，走一遍授权码加 PKCE 的实际步骤，最后对比两种 token 的分工与刷新方式。

## 授权不等于认证

这两个词在中文里经常被混着用，但它们解决的是不同问题。

**授权（Authorization）**：允许某个应用以我的名义访问我的某项资源。比如"让这个图片打印服务读取我的 Google Drive 照片"。
**认证（Authentication）**：确认"你是谁"。比如"这个用户确实是他自称的那个人"。

OAuth 2.0 只解决前者。它颁发的 `access token` 表达的是"这个客户端有权访问这些资源"，token 里**不包含用户身份**，也**不保证用户是否已经登录**。所以早期那种"用微信/微博登录"的 OAuth 实现，都是靠拿到 token 后再调一次 `userinfo` 接口猜身份——这不规范，也有漏洞。

**OpenID Connect（OIDC）** 就是在 OAuth 2.0 之上加了一层认证协议，它引入了 `id token`（一个 JWT），明确说明"用户是谁、在什么时候、由哪个认证服务器签发的"。

## 四个角色

| 角色 | 英文 | 说明 |
|---|---|---|
| 资源拥有者 | Resource Owner | 就是用户，他有权授权 |
| 客户端 | Client | 想访问资源的应用（前端/后端） |
| 授权服务器 | Authorization Server | 发 token 的那一方 |
| 资源服务器 | Resource Server | 持有资源、校验 token 的那一方 |

实际部署中授权服务器和资源服务器常常是同一个服务，但概念上要分开——尤其是做微服务时，各个业务服务都是资源服务器，统一由认证中心发 token。

## 四种授权流程

| 流程 | 适用场景 | 是否用 client secret | 是否已弃用 |
|---|---|---|---|
| 授权码 + PKCE | 有浏览器/能跳转的应用（Web、SPA、移动 App） | SPA/App 不用 | 否，推荐 |
| 客户端凭证 | 服务间调用，无用户参与 | 用 | 否 |
| 隐式流程 | 老式 SPA | 不用 | 已弃用，改用授权码 + PKCE |
| 密码模式 | 用户直接给账密 | 用 | 已弃用 |

### 授权码流程的实际步骤

```text
1. 客户端 → 浏览器跳转授权服务器
   GET /authorize?response_type=code&client_id=app1
       &redirect_uri=https://app.example/cb
       &scope=openid+profile&state=xyz&code_challenge=...

2. 用户登录并同意授权

3. 授权服务器 → 重定向回客户端，带回 code
   https://app.example/cb?code=AUTH_CODE&state=xyz

4. 客户端后端 → 授权服务器换 token（这一步带 client_secret）
   POST /token
     grant_type=authorization_code
     &code=AUTH_CODE
     &redirect_uri=https://app.example/cb
     &code_verifier=...

5. 授权服务器返回
   { "access_token": "...", "id_token": "...", "refresh_token": "...", "expires_in": 3600 }

6. 客户端用 access_token 调资源服务器
   GET /userinfo  Authorization: Bearer <access_token>
```

关键点：**授权码只在浏览器里传递，token 只通过后端直连获取**。这样 token 不会出现在 URL、浏览器历史、Referer 头里。

第 4 步用 curl 验证一遍，能直观看到参数长什么样：

```bash
curl -s -X POST https://auth.example.com/token \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  -d 'grant_type=authorization_code' \
  -d 'code=AUTH_CODE_HERE' \
  -d 'redirect_uri=https://app.example/cb' \
  -d 'client_id=app1' \
  -d 'client_secret=SECRET' \
  -d 'code_verifier=THE_ORIGINAL_VERIFIER'

# 返回
# {"access_token":"...","token_type":"Bearer","expires_in":3600,
#  "id_token":"eyJhbGciOi...","refresh_token":"..."}
```

## access token 与 id token

| 对比 | access_token | id_token |
|---|---|---|
| 给谁用 | 资源服务器 | 客户端自己 |
| 格式 | 不透明字符串或 JWT | 必须是 JWT |
| 内容 | 授权范围、有效期 | 用户标识（sub）、签发者（iss）、受众（aud） |
| 能否当登录凭证 | 不能 | 可以，但必须校验签名 |
| 有效期 | 短（分钟到小时） | 短，与 token 响应一起返回 |

id_token 必须做的校验：

1. **验签**：用授权服务器公布的公钥（JWKS 端点）验证签名，非对称算法才是正规做法。
2. **校验 `iss`**：签发者是不是预期的那个授权服务器。
3. **校验 `aud`**：受众是不是自己这个 client_id。
4. **校验 `exp` / `iat`**：是否过期。
5. **校验 `nonce`**：如果请求时带了 nonce，响应里的 nonce 必须一致。

漏掉其中任何一条，都可能被"用别人的 id_token 冒充登录"。

## 安全要点

**redirect_uri 必须精确匹配。** 这是 OAuth 里最常见的漏洞来源。如果允许前缀匹配或者通配符，攻击者可以注册 `https://app.example.evil.com/cb` 或者利用开放重定向，把授权码截走。

**state 防 CSRF。** 授权码流程有 CSRF 风险：攻击者把自己的授权码发给受害者，受害者用后登录到攻击者账号，之后的操作都在攻击者账号下（同 XSS 里提到的 Login CSRF）。`state` 是客户端生成的随机值，回调时校验，不匹配就拒绝。

**PKCE 防授权码截获。** 授权码在传输途中可能被截获（尤其是移动 App 的自定义 URL scheme）。PKCE 的做法是：客户端先生成一个 `code_verifier`，把它哈希成 `code_challenge` 放进授权请求；换 token 时提供原始 `code_verifier`，授权服务器校验两者是否匹配。截获了 code 但没有 verifier 也换不到 token。**公共客户端（SPA、App）必须用 PKCE**。

**SPA 不要用隐式流程。** 隐式流程直接把 token 放在 URL 片段里返回，会留在浏览器历史和日志里，也容易被注入脚本读取。现在推荐授权码 + PKCE，且不带 client_secret（因为前端代码藏不住密钥）。

**token 别放在 localStorage。** 与 XSS 那篇的结论一致：XSS 能读到。更稳妥的是让后端持有 token，前端只用一个 `HttpOnly` 的会话 Cookie；或者用 BFF（Backend for Frontend）模式做代理。

**scope 要最小化。** 应用只需要读用户昵称，就不要申请 `email`、`drive.file` 等无关权限。用户看到权限列表越少，越可能同意，被滥用时的损失也越小。

## token 的形态与刷新

access token 有两种常见形态。**不透明 token**（一串随机字符）需要资源服务器每次回调授权服务器或查共享存储来校验，好处是可以随时吊销，坏处是每次请求都有一次额外开销。**JWT 形态**自带签名和声明，资源服务器本地验签即可，性能好，但**无法主动吊销**——签发出去就有效到过期，除非再维护一份黑名单。

正因为吊销困难，实践上都是"access token 短命 + refresh token 长命"的组合：

- access token 有效期 5~60 分钟，泄漏了影响有限。
- refresh token 有效期数天到数月，只用于换新的 access token，必须存在服务端（不能放浏览器）。
- refresh token 要**轮换**：每次使用后签发新的、废弃旧的。如果检测到旧的 refresh token 被重复使用，说明它已泄漏，应该立刻吊销该用户的所有会话。这个机制叫 refresh token rotation with reuse detection。

还有一个容易忽略的细节：**token 的 audience 要分开**。给 A 服务的 access token 不能拿去访问 B 服务，资源服务器必须校验 `aud` 或 scope。否则一个权限较松的客户端拿到的 token 可以横向访问其他 API。

## OIDC 相比"裸 OAuth"多了什么

- **`/userinfo` 端点**：拿 access_token 换用户资料。
- **`id_token`**：标准化的身份断言。
- **`nonce` 参数**：防重放。
- **标准化的 scope**：`openid` 必填，`profile`、`email`、`address`、`phone` 是预定义的可选 scope。
- **Discovery 文档**：`/.well-known/openid-configuration` 列出所有端点与公钥地址，客户端可以自动配置。
- **登出规范**：前端通道与后端通道登出（`end_session_endpoint`）。

所以下次有人问"为什么不能直接用 OAuth 做登录"，答案是：OAuth 的 token 不携带身份语义，也没有定义身份断言的签名和校验规则，需要 OIDC 来补这一层。

## 参考资料

- RFC 6749 · The OAuth 2.0 Authorization Framework
- RFC 7636 · Proof Key for Code Exchange by OAuth Public Clients（PKCE）
- OpenID Connect Core 1.0
- OAuth 2.0 Security Best Current Practice（draft-ietf-oauth-security-topics）
