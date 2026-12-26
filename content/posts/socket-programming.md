---
title: Socket 编程：TCP 与 UDP 的最小示例
slug: socket-programming
date: 2026-07-18
description: 从 BSD Socket API 的设计到 TCP 服务器与客户端、UDP 收发的最小可运行示例，讲清阻塞边界与常见坑。
category: 网络与协议
tags: [Socket, 网络编程, 计算机网络]
---

给 `listen` 传的那个数字，说的是全连接队列的长度，不是并发连接数；`accept` 每次返回的是新 socket，而 `recv` 只有拿到空字节串才代表对端关闭。这几个函数的调用次序容易背，内核里的队列与状态却少有人细看。这篇从五元组与 BSD Socket API 的抽象讲起，给出 TCP 回显服务器与客户端、UDP 收发的最小可运行代码，并把这些高频坑和调试手段一并说清。

## Socket 是什么

传输层往上是操作系统接手的地方。应用要使用 TCP/UDP，得通过内核提供的接口，这个接口就是 **Socket API**（1983 年随 BSD 4.2 引入，所以叫 BSD Socket）。一个 socket 的抽象是「通信端点」，由五元组唯一标识：

```text
(协议, 本地 IP, 本地端口, 远端 IP, 远端端口)
```

TCP 连接的两端各持一个 socket，共享同一个五元组；UDP 无连接，一个 socket 可以先后与多个远端通信（`connect` 也只是记录默认目标，不发任何包）。

API 表面上是一堆函数调用，实际是在操作内核里的数据结构：`socket()` 创建、`bind()` 登记地址、`listen()` 建立半连接/全连接队列、`accept()` 从全连接队列取一条已完成的连接。理解「队列」的存在，比记住函数顺序重要得多——后文展开。

## TCP 的最小示例

先写一个能跑的回显服务器（echo server），Python 足以表达全部语义：

```python
# tcp_server.py
import socket

srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(("0.0.0.0", 9000))
srv.listen(128)                      # 全连接队列长度
print("listening on :9000")

while True:
    conn, addr = srv.accept()        # 阻塞直到有新连接
    with conn:
        print("connected from", addr)
        while True:
            data = conn.recv(4096)   # 阻塞直到有数据
            if not data:             # 返回 b"" 表示对端关闭
                print("closed")
                break
            conn.sendall(data)       # 尽量全部发出
```

```python
# tcp_client.py
import socket

c = socket.create_connection(("127.0.0.1", 9000))
c.sendall(b"hello\n")
print(c.recv(4096))                  # b'hello\n'
c.close()
```

五行 API 各自做了什么，对着内核状态看：

| 调用 | 作用 | 内核侧行为 |
|---|---|---|
| socket() | 创建端点 | 分配文件描述符与协议控制块 |
| bind() | 绑定本地地址端口 | 登记「协议+地址+端口」 |
| listen() | 开始监听 | 建立半连接与全连接队列 |
| accept() | 取出已完成连接 | 返回新 socket，原 socket 继续监听 |
| connect() | 主动连接 | 客户端发起三次握手 |

几个新手必踩的点，都藏在 `accept` 与 `listen` 的分工里：

**listen 的参数是队列不是并发数**。`listen(128)` 指的是全连接队列（已完成三次握手、等待 accept 取走）的长度。进程来不及 accept 时，握手照常完成、连接堆在队列里；队列满了，新握手被丢弃或拒绝（取决于 `tcp_abort_on_overflow`），表现为客户端「连接偶尔被重置」。调大 `somaxconn` 与应用 accept 速度才是正解。

**accept 返回的是新 socket**。监听 socket 永远只负责握手，每个新连接得到自己的 socket。所以「一个端口服务多个连接」不矛盾——五元组里还有远端 IP 和端口参与区分。

**recv 返回 b"" 才是关闭**。TCP 是字节流，`recv(4096)` 返回多少取决于当前缓冲区里有多少，**一次 send 不对应一次 recv**。返回空字节串是对端调用了 close（或 shutdown 写半部）的信号，这是唯一可靠的「结束」标志，而 `recv` 返回 0 之外任何异常都不代表关闭。

## TCP 的三个经典坑

**send 与 recv 的边界**。字节流没有消息边界，把 `sendall(b"hello")` 和 `sendall(b"world")` 当成两条消息是错的——对端可能一次 `recv` 拿到 `b"helloworld"`，也可能拿到 `b"hell"`。定界要靠应用层：长度前缀（先发 4 字节长度再发体）、分隔符（HTTP 的空行 `\r\n\r\n`）、或固定长度记录。HTTP/1.1 用的是 `Content-Length` 与 `Transfer-Encoding: chunked` 两种，本质就是长度前缀的变体。

**send 会阻塞**。对端不收、缓冲区满、发送方 write 就会阻塞（或非阻塞模式返回 `EAGAIN`）。一个连接的客户端停止读取但保持连接，服务器最终会卡在 send 上——「客户端卡死拖垮服务器」的典型机理。解法是事件驱动（epoll/kqueue）加每连接写缓冲，或干脆设置 `SO_SNDTIMEO`。

**TIME_WAIT 在主动关闭方**。大量短连接的客户端会积累 TIME_WAIT（约 60 秒），端口耗尽报 `Cannot assign requested address`。`SO_REUSEADDR` 允许绑定处于 TIME_WAIT 的地址（服务重启不再报 Address already in use），但**不解决客户端出口端口耗尽**——那要靠连接复用（连接池）或扩端口范围。这两个问题常被混为一谈，`tcp_tw_reuse` 只对出站连接有用。

## UDP 的最小示例

UDP 无连接、无确认、不保证到达，API 也简化到两个动作：

```python
# udp_server.py
import socket

srv = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
srv.bind(("0.0.0.0", 9001))
print("udp listening :9001")

while True:
    data, addr = srv.recvfrom(4096)   # 每次收一个完整数据报
    print("from", addr, "got", data)
    srv.sendto(data, addr)            # 向来源回发
```

```python
# udp_client.py
import socket

c = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
c.settimeout(2)
c.sendto(b"ping", ("127.0.0.1", 9001))
data, _ = c.recvfrom(4096)            # 等回包，超时抛异常
print(data)
```

UDP 的语义差异是根本性的：**保留消息边界**（一次 `sendto` 对应一次 `recvfrom`，不存在粘连），**没有任何可靠性**（丢、重、乱序都可能），**没有流控**（发快了直接丢，没有反馈）。所以 UDP 之上的应用要么自己扛（DNS 用单次请求应答 + 重传；视频通话容忍丢包但要求低延迟，丢就丢了），要么在应用层重建可靠性（QUIC 是这个思路的完整实现）。

一个常被忽略的点：`recvfrom(4096)` 如果数据报超过 4096 字节，**多余部分被截断丢弃**，不会像 TCP 那样下次继续读。所以 UDP 缓冲要么开够（按应用协议最大包），要么用更大的 socket 缓冲区。

## 什么时候选 TCP，什么时候选 UDP

| 考量 | 选 TCP | 选 UDP |
|---|---|---|
| 数据完整性 | 必须完整到达 | 可容忍丢或自建重传 |
| 交互模式 | 请求应答、长会话 | 单发即忘、流媒体 |
| 延迟敏感度 | 可接受握手与重传延迟 | 首包时延与抖动优先 |
| 连接数 | 中等规模（每连接有内核开销） | 海量客户端轮询 |

DNS 用 UDP（单包应答，丢了自己重试更简单）、QUIC 用 UDP（要绕过内核 TCP 的僵化）、视频会议用 UDP（迟到的帧不如丢掉）、其余绝大多数应用用 TCP。选型的本质判断：**可靠性是内核代劳更便宜，还是应用自己实现更便宜**。现代倾向后者的场景在增加，因为应用比内核更懂自己的需求（QUIC 的按流重传、HTTP/3 的迁移连接）。

## 观察与调试

把程序跑起来之后，验证比猜测可靠：

```bash
# 看监听与连接状态（-l 监听、-t TCP、-p 进程）
ss -tlnp
ss -tnp state established '( sport = :9000 )'

# 实时跟踪连接建立与关闭
tcpdump -i lo port 9000 -nn

# 两个终端分别跑 server 和 client
python3 tcp_server.py &
python3 tcp_client.py
```

抓包时对照前面的文章看三次握手、PSH、FIN 的时序，把内核行为和 API 调用的对应关系钉死：`connect()` 返回的时刻对应第三次 ACK 发出，`accept()` 返回对应握手完成进入全连接队列，`close()` 对应 FIN 的起点。这一层对应关系打通后，再读 `ss -ti` 输出里的 rtt、cwnd、retrans 就顺理成章了。

最后提一个工程实践：生产代码不要直接用裸 socket 写业务。上面这些示例的价值在于理解底层语义（阻塞边界、关闭语义、队列行为），而真实服务要面对的并发模型（多线程、事件循环、协程）、超时治理、优雅退出，用成熟的框架或库（asyncio、netty、libuv）会更稳妥。但出了问题往下挖的时候，能看懂这层裸接口仍然是不可替代的能力。

## 参考资料

- 《计算机网络：自顶向下方法（第 8 版）》第 2.7 节 Socket 编程
- Stevens, Fenner, Rudoff · UNIX Network Programming, Volume 1（第 4 版/第 3 版）
- man 手册：socket(2)、listen(2)、accept(2)、udp(7)
- RFC 9293 · Transmission Control Protocol（语义规范）
