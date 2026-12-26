---
title: L4/L7 负载均衡与 proxy protocol
slug: proxy-protocol-and-l4-l7
date: 2026-10-16
description: L4 转发字节流，L7 解析应用协议。两者能力边界不同，而 proxy protocol 是让后端在四层转发后仍能拿到真实客户端 IP 的补丁。
category: 网络与协议
tags: [负载均衡, 反向代理, 网络]
---

请求经过一层转发，后端看到的源地址就成了转发器自己的 IP，日志里的客户端地址随之失真。要分清这个麻烦，得先弄清四层与七层负载均衡的能力边界：一个只转字节流，一个要解析应用协议。这篇说明客户端地址是在哪一步丢的，比较应用层请求头与二进制头这两种补法的取舍，再讲配置验证、会话保持与健康检查，给出选型判断。

## L4 与 L7 的分界

分界线是**是否解析应用层**。

**L4（传输层）负载均衡**只看 IP 和端口，转发的是字节流。它不关心里面是 HTTP 还是 MySQL，因此：

- 性能极高，百万级并发连接无压力（LVS、DPDK 实现的 DPVS 能做到线速）；
- 协议无关，TCP/UDP 都能转；
- 无法做「按 URL 路由」「改头部」「终止 TLS」这类操作。

**L7（应用层）负载均衡**要完整解析协议，因此能：

- 按路径、Host、Header、Cookie 路由；
- 终止 TLS 并重新加密到后端（或明文到内网）；
- 改写请求/响应、限流、鉴权、注入追踪头；
- 连接池复用（后端看到的是一条长连接，不是每个客户端一条）。

| 维度 | L4 | L7 |
|---|---|---|
| 转发依据 | 五元组 | 应用层字段（URL、Host、Header） |
| 性能 | 高（内核态或 DPDK） | 中（要解析、要拷贝） |
| 协议感知 | 无 | 有 |
| TLS | 透传（不改证书） | 终止（需要证书） |
| 客户端 IP 传递 | 网络层天然保留 | 需要额外机制（XFF / proxy protocol） |
| 典型产品 | LVS、IPVS、DPVS、云厂商 NLB | nginx、HAProxy、Envoy、ALB |

> L4 和 L7 不是互斥选择，而是**分层叠加**：常见架构是 L4 做入口（四层转发 + DDoS 清洗 + 多活调度），后面挂一组 L7 做业务路由。L4 层的转发不做 TLS 终止，证书统一在 L7 层管理，这样证书轮换只影响一层。

## 客户端 IP 是怎么丢的

L4 转发时，后端看到的源地址是**负载均衡器的地址**，不是客户端地址。如果做的是 NAT 模式（DNAT），源 IP 被改写；如果是 DR 模式（Direct Routing，LVS 的常见模式）或 IP 隧道模式，源 IP 保留但后端需要配置 VIP 到 lo 上。

L7 反代的情况更明确：nginx 与后端建一条新连接，后端看到的源 IP 就是 nginx 的 IP。要恢复客户端真实 IP，有两条路：

**X-Forwarded-For（XFF）**：应用层头。反代把客户端 IP 追加到 XFF 头里，后端从右往左解析。问题是：

- 这个头是**可伪造的**：客户端可以自己带一个 `X-Forwarded-For: 1.2.3.4`，如果反代不覆盖而是追加，后端读第一个就上当；
- 只在 HTTP 里有效，TCP/UDP 场景用不了；
- 每一跳都可能改写或丢弃这个头。

**Proxy Protocol**（HAProxy 提出）：在**连接建立后的第一批字节**里插入一个文本头，把真实的源/目的地址和端口告诉后端。

```text
# Proxy Protocol v1（文本，一行）
PROXY TCP4 192.168.0.1 192.168.0.11 56324 443\r\n
# 之后紧跟原始的 HTTP 请求
GET / HTTP/1.1\r\n

# Proxy Protocol v2（二进制，更高效，支持 IPv6 和 TLV）
0D 0A 0D 0A 00 0D 0A 51 55 49 54 0A   ← 12 字节签名
21                                    ← 版本 2，PROXY 命令
11                                    ← AF_INET + STREAM
00 0C                                 ← 地址块长度 12 字节
C0 A8 00 01  C0 A8 00 0B              ← 源/目的 IPv4
DC 44  01 BB                          ← 源/目的端口
```

> Proxy Protocol 的本质是一个「带外信息的内联传递」的 hack。它不需要协议协商、不改变端口、不需要额外连接，代价是**后端必须预先知道这条连接带不带 proxy protocol 头**——因为它不是可协商的，只能靠配置决定。这就是为什么它只在「自己控制两端」的场景（LB + 自己的后端）好用，公网服务不能用。

## 配置与验证

HAProxy 侧（发送端）：

```text
frontend fe_https
    bind *:443 ssl crt /etc/haproxy/certs/
    default_backend be_app

backend be_app
    # 给后端连接插入 proxy protocol v2 头
    server app1 10.0.0.11:8080 send-proxy-v2
    server app2 10.0.0.12:8080 send-proxy-v2
```

nginx 侧（接收端）：

```nginx
server {
    listen 8080 proxy_protocol;
    # 从 proxy protocol 头里取真实 IP，并写进日志
    set_real_ip_from 10.0.0.0/24;
    real_ip_header proxy_protocol;
    access_log /var/log/nginx/access.log combined;
}
```

验证方法：抓包看连接开头是不是 `PROXY TCP4 ...`，或者看后端日志里的客户端 IP 是否合理。

```bash
# 抓连接的第一个包，确认有没有 proxy protocol 头
tcpdump -i eth0 -A -c 3 'tcp port 8080 and tcp[((tcp[12:1] & 0xf0) >> 2):4] = 0x50524f58'
# 0x50524f58 是 ASCII "PROX"
# 或用 tshark 直接解码
tshark -i eth0 -Y 'tcp.port == 8080' -V | grep -i proxy
```

nginx 里有个容易踩的坑：`listen 8080 proxy_protocol;` 和 `real_ip_header proxy_protocol;` 必须**同时**配。只配前者，nginx 能识别协议但 `$remote_addr` 还是 LB 的 IP（需要用 `$proxy_protocol_addr` 变量取）；只配后者不配前者，nginx 会把 PROXY 头当成 HTTP 请求行，直接返回 400。

## 其他传递方式

除了 XFF 和 proxy protocol，还有几种：

| 方式 | 层次 | 适用 | 局限 |
|---|---|---|---|
| X-Forwarded-For | HTTP 头 | HTTP/HTTPS | 可伪造，只 HTTP |
| Forwarded (RFC 7239) | HTTP 头 | 语义更规范 | 支持度不如 XFF |
| proxy protocol | 连接开头 | 任意 TCP/UDP | 两端都要配，不可协商 |
| PROXY 头（HAProxy） | 同 proxy protocol | 同上 | 同义 |
| TPROXY（Linux） | 内核透明代理 | 保留源 IP 且不改包 | 需要策略路由 + iptables mangle |
| IP_TRANSPARENT socket | 应用层 | 应用自己实现 | 需要 CAP_NET_ADMIN |

`TPROXY` 值得单独说：它让负载均衡器在不改写报文的情况下把流量交给本地 socket，应用可以直接看到客户端源 IP。代价是配置复杂（策略路由、`ip rule`、`iptables -t mangle` 的 TPROXY 规则），而且需要在应用层用 `IP_TRANSPARENT` 绑定非本地地址。

## 会话保持与健康检查

L4 层的会话保持只能靠源 IP hash（`balance source`），在 NAT 后面（大量用户共用一个出口 IP）会严重失衡。L7 可以用 cookie 或 header 做精确的粘性会话。这也是「需要会话保持的业务应该上 L7」的原因。

健康检查分两种：**被动检查**（看真实流量的失败率，比如 nginx 的 `max_fails`）和**主动检查**（周期性发探测请求）。主动检查在 L4 层只能做 TCP 握手探测（端口活不活），L7 层才能做 HTTP `/healthz`。前面讲过 TCP 探测的假阳性问题：端口活着不代表应用能处理请求，所以 L7 健康检查更可信。

## 选型判断

回到工程决策，可以把问题收敛成几个是非题：

**需要按 HTTP 路径/Host 路由吗？** 需要就是 L7，没有商量。L4 看不到应用层内容。

**需要终止 TLS 吗？** 需要在 L7 层做，证书集中管理。如果只想透传（端到端加密到后端），L4 更合适，但后端要自己管证书，且无法按 SNI 以外的信息路由。

**并发连接数是否超过单机百万级？** 是的话 L4（或 DPDK 方案）是唯一选项，L7 的每连接内存开销撑不住。

**是否需要看到真实客户端 IP 做审计/风控？** 这是决定用 XFF 还是 proxy protocol 的关键。审计和合规场景下 XFF 的可伪造性是不可接受的，必须用 proxy protocol 或者 TPROXY。

**后端是否支持 proxy protocol？** 这是最常见的落地障碍。很多自研服务（尤其是老的 TCP 服务）不识别 PROXY 头，一加上就解析失败。这种情况要么改造后端，要么用 TPROXY 保留源 IP，要么接受「只有 L7 层才看得到真实 IP」的限制。

> 实际生产里最常见的架构是：L4 入口（云厂商 NLB / LVS）做四层转发与清洗，后面 L7（nginx / Envoy）做业务路由与 TLS 终止，L4 到 L7 之间用 proxy protocol 传递源 IP，L7 到后端用 XFF。这样每一层的职责清晰，证书只在一层管理，排查时也容易定位是哪一层丢的信息。

## 常见坑

**XFF 被伪造导致越权**：业务代码读 XFF 的第一个 IP 做白名单，攻击者带一个伪造头就绕过了。正确做法是只信任最靠近应用的信任跳，从右往左取，或者干脆用 proxy protocol。

**后端开了 proxy protocol 但前面不是**：连接一上来就是 `GET / HTTP/1.1`，nginx 等不到 `PROXY` 头，超时后返回 400。这类故障是配置不对称导致的，排查时先确认两端的配置是否匹配。

**UDP 的 proxy protocol**：v2 支持 UDP（`PROXY` 命令 + `DGRAM` 类型），但并不是所有实现都支持，尤其是一些基于 eBPF 的 LB。上之前要验证。

**TLS 透传 + proxy protocol 组合**：如果 L4 只透传 TLS，后端 L7 要终止 TLS 并读 proxy protocol，顺序必须是「先解析 proxy protocol，再解 TLS」——因为 proxy protocol 头是明文在 TLS 之前的。nginx 的 `ssl` + `proxy_protocol` 可以同时用，但如果中间还有一层 TLS 再加密，头的位置就错了。

**多个 proxy protocol 头**：链路上如果经过两个 LB 都加了头，后端只能看到最外层那个（第一个），后面会被当成请求内容解析失败。要么在入口统一处理，要么用 v2 的 TLV 扩展传递更多信息。

## 参考资料

- HAProxy 文档：Proxy Protocol（https://www.haproxy.org/download/2.8/doc/proxy-protocol.txt）
- RFC 7239 · Forwarded HTTP Extension
- nginx 官方文档：ngx_http_realip_module / proxy_protocol
- Linux 内核文档：netfilter TPROXY 与策略路由
