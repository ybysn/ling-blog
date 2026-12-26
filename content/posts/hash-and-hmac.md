---
title: 哈希函数、HMAC 与口令存储
slug: hash-and-hmac
date: 2026-10-25
description: 哈希保证完整性不保证身份，HMAC 补上密钥，口令存储则要慢哈希加盐。三者用途不可混用。
category: 信息安全
tags: [哈希, HMAC, 密码学]
---

给手机号算一次 SHA-256 再入库，看着像脱敏，可手机号的可能取值不过十亿种，全量跑一遍只要几秒钟。哈希能证明数据没被改过，却证明不了数据来自谁——因为任何人都算得出同一个摘要。这篇划清这条边界，讲长度扩展攻击如何逼出 HMAC、口令存储为什么必须用慢哈希加盐，也给出签名验证的顺序与加固清单。

## 哈希函数到底承诺了什么

密码学哈希把任意长度输入映射成固定长度输出，并承诺三件事：原像难求（给定摘要找不到原文）、第二原像难求（给定原文找不到另一个同摘要的输入）、抗碰撞（找不到任意两个同摘要的输入）。此外还要求雪崩效应：输入改一位，输出大约一半位翻转。

这四条承诺都不包含「只有特定的人才能算出这个摘要」。**任何人都能对任何数据算哈希**，所以哈希只能证明「数据没变」，不能证明「数据来自谁」。这个边界必须先划清，否则后面的误用几乎是必然的。

| 用途 | 需要的性质 | 正确工具 |
|---|---|---|
| 文件完整性校验 | 抗碰撞、雪崩 | SHA-256 / SHA-3 |
| 消息认证（证明来源） | 需要密钥 | HMAC-SHA256 |
| 口令存储 | 慢、抗并行 | Argon2id / scrypt / PBKDF2 |
| 快速索引、去重 | 只需稳定映射 | 非密码学哈希（xxHash、MurmurHash） |

SHA-256 与 SHA-3（Keccak）目前都安全。MD5 与 SHA-1 已实际产生碰撞，任何安全相关场合都不应使用，即便只是「算个校验和」也建议统一换成 SHA-256，避免有人把它挪用到签名场景。

> 一个容易忽略的细节：哈希不加密。把手机号做 SHA-256 存进数据库，看起来「脱敏」了，但手机号空间只有十亿量级，全量枚举几秒钟就能反查。低熵输入必须配盐。

## 长度扩展攻击与 HMAC 的诞生

一个经典的自研认证方案是 `token = H(secret || message)`，服务端收到后重算并比较。它的问题在于多数哈希算法（MD5、SHA-1、SHA-256 这类 Merkle–Damgård 结构）的分组迭代方式：`H(secret || message)` 的最终状态就是摘要本身，攻击者拿到摘要后可以把它当作中间状态，继续追加数据算出 `H(secret || message || padding || extra)` 的合法摘要，而完全不需要知道 secret。

这不是理论推演，早期的大量 API 签名方案都被它击破。修复方式就是 HMAC：不再把密钥当消息前缀拼进去，而是用密钥做两次带填充的哈希。

```text
HMAC(K, m) = H( (K' xor opad) || H( (K' xor ipad) || m ) )

K'  = K 补零或哈希到分组长度
ipad = 0x36 重复分组长度次
opad = 0x5c 重复分组长度次
```

内层哈希把消息压成固定长度，外层再整体哈希一次，攻击者无法从最终摘要恢复内层状态，长度扩展被切断。同时密钥参与两次运算，摘要无法脱离密钥计算。

工程上的等价替代是直接用 SHA-256 之类的 AEAD 认证标签（例如 HKDF、AEAD 里的 tag），或者用更现代的 keyed hash。但如果你要「给消息加个签名式的摘要」，HMAC 仍是最简单可靠的选择。

```python
import hmac
import hashlib

def sign(secret: bytes, payload: bytes) -> str:
    return hmac.new(secret, payload, hashlib.sha256).hexdigest()

def verify(secret: bytes, payload: bytes, got: str) -> bool:
    expect = sign(secret, payload)
    # 必须常量时间比较，避免按字节提前返回泄露信息
    return hmac.compare_digest(expect, got)
```

这里的 `compare_digest` 不是可选项。用 `==` 比较摘要，比较耗时与匹配前缀长度相关，理论上可被逐字节爆破。这个差异在高并发网络场景下可以被统计出来。

> 签名验证的正确顺序是：先验签，再解析。反过来「解析出字段再验签」会让解析器先接触不可信数据，把解析漏洞暴露在签名保护之前。

## 口令存储：为什么必须慢

口令存储与消息认证的目标完全不同。口令熵低（用户会选 `password123`），攻击者可以离线高速枚举。防御手段不是让哈希更难算一次，而是**让每次尝试变贵、让并行变难**。

- 加盐：每个口令配唯一随机盐，防彩虹表与批量枚举。盐不需要保密，与摘要存在一起。
- 慢哈希：故意消耗 CPU 与内存。bcrypt、scrypt、Argon2 都属于这类。
- 抗并行：Argon2id、scrypt 需要可观内存，GPU 与 ASIC 的优势被削弱。

参数怎么定？没有普适答案，取决于你的硬件与登录延迟预算。Argon2id 的常见起步值是 64 MB 内存、3 轮迭代、1 并行度，然后按实际登录耗时调整到 100–500 毫秒。要写进配置并定期复核，因为硬件在变快。

```python
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

ph = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=1)

def store(password: str) -> str:
    return ph.hash(password)          # 输出自带盐与参数，便于后续升级

def check(stored: str, password: str) -> bool:
    try:
        return ph.verify(stored, password)
    except VerifyMismatchError:
        return False
```

注意 `ph.hash` 的输出把算法、参数、盐、摘要都编码在一个字符串里。这样做的好处是升级参数时可以在用户下次登录成功后用 `check_needs_rehash` 静默重算，不用强制全员改密。

旧系统里常见 `md5(password)` 或 `sha256(password + salt)`。这类方案的问题是单轮哈希太快，现代 GPU 每秒可以算数十亿次。迁移策略通常是「双写」：老用户登录时用旧算法验证，验证通过后立即用新算法重新存储，逐步淘汰旧数据。

## 常见坑

**用同一个哈希做多件事。** 用 `H(password)` 派生加密密钥、又用它做身份标识、还存进数据库当口令摘要，一处泄露处处沦陷。用 HKDF 按用途分离派生密钥。

**自研盐值。** 用用户名当盐，问题是用户名可枚举、可预测，且用户改名后盐就失效。用密码学随机源生成 16 字节盐。

**截断摘要。** 为了省空间把 SHA-256 截到 64 位当认证标签，碰撞概率从 2^128 降到 2^64，攻击成本大幅下降。密码学原语的长度不要凭感觉裁。

**把哈希当随机数发生器。** `H(时间戳)` 可预测，不是随机源。生成盐、nonce、密钥一律用 CSPRNG（Python 的 `secrets`、系统的 `/dev/urandom`）。

**校验和与安全哈希混用。** 下载页用 MD5 校验和，用户就以为这是安全验证。它只能防传输损坏，无法防篡改，应该提供 SHA-256 并配合签名。

**盐值复用或过短。** 全局共用同一个盐，等于没有盐，攻击者可以一次枚举同时命中所有用户；盐长不足 8 字节也容易被预计算覆盖。盐的价值在于唯一性与不可预测，长度 16 字节起步。

**忘了口令长度上限。** 接受任意长度口令，攻击者提交 1 MB 的「口令」，服务端每次验证都要对这 1 MB 做慢哈希，直接变成 CPU 耗尽型拒绝服务。在入口处限制最大长度（例如 128 字符）并拒绝超长输入，这个限制不影响安全，因为超长口令的真实熵早已饱和。

## 加固清单

- 完整性校验统一 SHA-256 或 SHA-3，禁用 MD5/SHA-1。
- 消息认证用 HMAC-SHA256 或 AEAD 标签，禁止 `H(secret || message)` 这种拼接式签名。
- 摘要比较用常量时间函数。
- 口令用 Argon2id 或 scrypt，唯一随机盐，参数按登录耗时调整并可平滑升级。
- 低熵敏感字段（手机号、身份证）加盐哈希或直接加密，不要裸哈希。
- 随机值一律来自 CSPRNG。
- 下载包同时提供 SHA-256 摘要与发布签名，并在文档里说明校验方法。

## 参考资料

- RFC 2104 · HMAC: Keyed-Hashing for Message Authentication
- NIST FIPS 198-1 · The Keyed-Hash Message Authentication Code (HMAC)
- NIST SP 800-132 · Recommendation for Password-Based Key Derivation
- OWASP · Password Storage Cheat Sheet
