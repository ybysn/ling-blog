---
title: SSH 密钥登录与端口转发：免密、跳板与内网穿透
slug: ssh-keys-and-tunnels
date: 2026-12-04
description: 从生成密钥对、配置 authorized_keys、关闭密码登录，到三种端口转发（本地、远程、动态）的原理与实战命令，一篇讲完 SSH 的日常核心用法。
category: 操作系统
tags: [SSH, Linux, 网络安全, 运维]
---

密码和密钥都在加密通道里传递，差别在于凭据有没有真的离开过本机：公钥认证让客户端用私钥签名，服务器用事先存好的公钥验签，没有可被冒充的东西。这篇从这次握手讲起，一步步交代生成密钥对、上传公钥、关闭密码登录、配置别名与 ProxyJump，再把本地、远程、动态三种端口转发的原理和命令逐个拆开。

## 握手过程：为什么密钥登录比密码安全

SSH 在传输层之上先做一次版本协商与密钥交换，协商出会话密钥后，后面的所有内容都在加密通道里跑。加密本身和「用密码还是用密钥」无关——两种认证方式都在加密通道内进行。

真正的差别在**凭据有没有在网络上传输**。密码认证是把密码交给服务器去比对，一旦服务器是伪造的、或者中间人做了转发，密码就泄露了；而且密码可以被暴力尝试，服务端无法区分「输错」和「猜」。公钥认证则是：客户端证明「我持有这个私钥」，用私钥对一段会话相关的数据做签名，服务器用 `authorized_keys` 里的公钥验签。私钥从头到尾没有离开本机，服务器也没有任何东西可以拿去冒充客户端。这就是密钥登录更安全的根本原因。

## 密钥登录

### 生成密钥对

```bash
ssh-keygen -t ed25519 -C "you@example.com"
```

默认生成 `~/.ssh/id_ed25519`（私钥）与 `~/.ssh/id_ed25519.pub`（公钥）。**私钥绝不外传**，公钥放到服务器上。

`-C` 后面的注释会附在公钥末尾，多人共用一台机器时用来标注归属，很有用。密钥类型的选择：

| 类型 | 安全性 | 兼容性 | 建议 |
|---|---|---|---|
| `ed25519` | 高，抗侧信道 | 较新版本都支持 | 首选 |
| `rsa` + 4096 位 | 高 | 最广 | 老旧系统用这个 |
| `ecdsa` | 中，实现依赖随机数 | 广 | 一般不建议新生成 |
| `dsa` | 已不安全 | 旧 | 不要用 |

建议给私钥加口令（passphrase）。加了口令之后私钥文件被拷走也无法直接使用，配合 `ssh-agent` 又能避免每次都输入。生成时直接用上面的命令、在提示 `Enter passphrase` 时输入即可；想换口令用 `ssh-keygen -p -f ~/.ssh/id_ed25519`，不必重新生成密钥：

```bash
eval "$(ssh-agent -s)"
ssh-add ~/.ssh/id_ed25519        # 输入一次口令，本次会话内免输
```

`ssh-add -l` 可以列出已加载的密钥。macOS 上可以用 `ssh-add --apple-use-keychain` 把口令存进钥匙串，重启后不用再输。

### 上传公钥

```bash
ssh-copy-id -i ~/.ssh/id_ed25519.pub user@server
```

等价于手动把公钥内容追加到服务器的 `~/.ssh/authorized_keys`，并确保权限正确：

```bash
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

没有 `ssh-copy-id` 时（比如某些精简镜像），用管道也行：

```bash
cat ~/.ssh/id_ed25519.pub | ssh user@server \
  'mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys'
```

权限问题值得强调一次：`authorized_keys` 必须对属主可读写、对组和其他人不可访问，否则 OpenSSH 出于安全考虑会**直接拒绝**这个文件，日志里给出 `Authentication refused: bad ownership or modes`。同理，用户的家目录不能让其他人可写，否则攻击者可以替换 `.ssh`。

### 关闭密码登录（确认密钥能登后再做）

编辑 `/etc/ssh/sshd_config`：

```
PasswordAuthentication no
PubkeyAuthentication yes
PermitRootLogin prohibit-password
```

然后 `sudo systemctl reload sshd`。**改完务必保留一个已登录会话做验证**，避免把自己锁在外面。

有两点容易踩：

- 有些发行版把配置拆到 `/etc/ssh/sshd_config.d/*.conf`，主配置里的值可能被 drop-in 文件覆盖。用 `sshd -T | grep -i passwordauthentication` 看**生效值**，比翻文件可靠。
- `reload` 不会断开已建立的连接，`restart` 会。改认证相关配置建议用 `reload`，然后用第二个终端新开连接验证，确认成功再关掉旧会话。

改完的验证命令：

```bash
sudo sshd -t                       # 语法检查，改错会直接报出来
sudo sshd -T | grep -Ei 'passwordauthentication|pubkeyauthentication|permitrootlogin'
```

### 配置别名

`~/.ssh/config`：

```
Host prod
    HostName 203.0.113.10
    User deploy
    Port 2222
    IdentityFile ~/.ssh/id_ed25519
    ServerAliveInterval 60
```

之后直接 `ssh prod`。

这个文件本身就是个轻量资产清单：主机地址、端口、用户、密钥都集中在一处，不用在每次连接时背参数。加上 `IdentitiesOnly yes` 可以强制只用指定的密钥，避免 agent 里塞了几十把密钥、服务器逐个尝试导致 `Too many authentication failures`。

## 跳板机与 ProxyJump

真实环境里的机器大多不直接暴露公网，要先登跳板机（bastion），再跳到目标机。老写法是 `ProxyCommand` 加 `nc`，新写法用 `ProxyJump`：

```bash
ssh -J deploy@bastion.example.com deploy@10.0.1.25
```

也可以写在 `~/.ssh/config` 里，多级跳板用逗号分隔：

```
Host bastion
    HostName 203.0.113.10
    User deploy
    IdentityFile ~/.ssh/id_ed25519

Host app-01
    HostName 10.0.1.25
    User deploy
    ProxyJump bastion
    IdentityFile ~/.ssh/id_ed25519
```

之后 `ssh app-01` 一步到位。`-J` 的好处是不需要在跳板机上装 `nc`，跳转由客户端本地完成，跳板机只转发加密后的 TCP 流。多级跳板写 `-J user1@hop1,user2@hop2`。用 `-v` 调试时能看到 `Authenticating to hop1` 这样的行，方便确认在哪一跳失败。

## 三种端口转发

### 本地转发（-L）：把远端服务映射到本地

```bash
ssh -L 5432:127.0.0.1:5432 user@db-host
```

本机访问 `localhost:5432` 的流量会经过 SSH 隧道，由 db-host 转发到它自己的 5432。常用于安全地访问只监听内网的数据库。

`-L` 的参数格式是 `本地监听地址:本地端口:目标地址:目标端口`。这里最容易搞混的是「目标地址」的参照系：它是由**SSH 服务端**去解析和连接的。所以 `-L 5432:127.0.0.1:5432` 里的 `127.0.0.1` 指的是 db-host 自己，而不是你的本机。要经由 db-host 去访问第三台机器，就写成 `-L 3306:10.0.2.9:3306`，由 db-host 发起对内网 10.0.2.9 的连接。

### 远程转发（-R）：把本地服务暴露给远端

```bash
ssh -R 8080:127.0.0.1:3000 user@public-server
```

在 public-server 上监听 8080，把流量转发回你本机的 3000 端口。常用于内网穿透、临时演示。

### 动态转发（-D）：本地 SOCKS 代理

```bash
ssh -D 1080 user@server
```

在本机开一个 SOCKS5 代理端口 1080，所有走这个代理的流量都从 server 出去。相当于用 SSH 实现了一个临时 VPN。

验证代理是否生效：

```bash
curl --socks5-hostname 127.0.0.1:1080 https://ifconfig.me
```

`--socks5-hostname` 表示域名也在远端解析，避免本机 DNS 泄露，这一点在受限网络里很关键。

| 参数 | 方向 | 监听位置 | 典型用途 |
|---|---|---|---|
| `-L` | 远端 → 本地 | 本地 | 访问内网数据库、管理后台 |
| `-R` | 本地 → 远端 | 远端 | 内网穿透、临时对外服务 |
| `-D` | 全部流量 → 远端 | 本地 SOCKS | 临时加密出口 |

三个参数都建议加 `-N`（不执行远程命令，只做转发）和 `-f`（转入后台），例如 `ssh -fN -L 5432:127.0.0.1:5432 prod`。

## 端口转发的服务端约束

转发不生效时，先看服务端有没有允许：

```
AllowTcpForwarding yes            # 可设 all / local / remote / no
GatewayPorts no                   # 是否允许 -R 监听非回环地址
```

`GatewayPorts` 默认是 `no`，此时 `-R 8080:...` 只会在服务端的 `127.0.0.1:8080` 上监听，外网访问不到。想对外暴露要设 `GatewayPorts yes`（或 `clientspecified`），或者用 `-R 0.0.0.0:8080:127.0.0.1:3000` 显式指定。这经常被误判成「转发失败」，实际是绑定地址的问题。

另外，`-L` 侧的本地监听地址也默认只绑 `127.0.0.1`。如果希望同一网段的其他机器能用你的隧道，可以写 `-L 0.0.0.0:5432:127.0.0.1:5432`，但要清楚这意味着别人也能用你的身份访问内网资源。

## 保持连接与复用

```
ServerAliveInterval 60
ServerAliveCountMax 3
ControlMaster auto
ControlPath ~/.ssh/cm-%r@%h:%p
ControlPersist 10m
```

`ControlMaster` 复用已有连接，第二次 `ssh`、`scp`、`git push` 不用重新握手，速度明显更快。

两个参数是成对的：`ServerAliveInterval 60` 表示每 60 秒发一次心跳，`ServerAliveCountMax 3` 表示连续 3 次没有响应就断开。这样做的目的是让 NAT 网关或防火墙里的连接表不会因为空闲被回收，同时也能及时发现对端已经消失。客户端侧有这两个参数，服务端侧对应的是 `ClientAliveInterval` 和 `ClientAliveCountMax`。

注意 `ControlPath` 的路径长度受 Unix domain socket 的路径上限（Linux 约 108 字节）限制。当 `~/.ssh/cm-%r@%h:%p` 展开后太长时，连接会报 `ControlPath too long`，解决办法是换短路径，比如 `/tmp/cm-%C`，`%C` 是整条连接参数的哈希值。

## 常见问题

- **`Permission denied (publickey)`**：服务器上 `authorized_keys` 权限过宽（必须 600），或 `~/.ssh` 不是 700，或 SELinux 上下文不对。
- **连接被重置**：可能被防火墙或云安全组拦了；换端口、检查安全组。
- **`Host key verification failed`**：服务器重装后指纹变了，确认无误后用 `ssh-keygen -R host` 清除旧记录。
- **转发不生效**：检查 `sshd_config` 里 `AllowTcpForwarding` 是否被设为 no。

排查这类问题有个固定套路：客户端加 `-vvv`，服务端看 `journalctl -u sshd -f`。前者的输出会明确告诉你试了哪些密钥、服务器接受或拒绝了哪一种；后者能看到权限检查的失败原因。比反复试错快很多。

`-vvv` 输出里几个关键行值得记住：`Offering public key` 表示客户端主动提供了密钥，`Server accepts key` 表示服务端认可，`Authenticated to host` 表示认证完成。如果压根没有 `Offering public key`，说明客户端没找到匹配的密钥，问题在 `IdentityFile` 路径或 `IdentitiesOnly` 配置；如果提供了但被拒绝，问题在服务端的 `authorized_keys` 内容或权限。

## 参考资料

- OpenSSH 官方手册：ssh(1)、ssh_config(5)、sshd_config(5)
- man 手册：ssh-keygen、ssh-copy-id
- OpenSSH Release Notes：ProxyJump 与 ed25519 支持
