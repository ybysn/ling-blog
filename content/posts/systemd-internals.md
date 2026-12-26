---
title: systemd：单元、依赖与启动流程
slug: systemd-internals
date: 2026-10-16
description: systemd 不只是 init。从单元文件与依赖关系、目标与事务、cgroup 与 socket 激活讲清它如何组织启动，以及那些反直觉的行为。
category: 操作系统
tags: [systemd, init, Linux]
---

开机过程在很多人心里还是一串按顺序执行的脚本，而 systemd 走的是声明式路线：你只写下依赖，顺序由它自己算出来，还能并行。单元文件怎么描述服务、target 如何把单元组织成一次事务、cgroup 与 socket 激活起什么作用，都是这套模型的不同侧面。这篇讲清它到底管什么，以及那些与旧习惯冲突、让人反复踩到的行为。

## systemd 到底管什么

systemd 是 Linux 的 init 系统，也是服务管理器。它接管了 PID 1 的位置，负责从内核交出控制权之后的一切：挂载文件系统、启动服务、管理日志、处理设备热插拔、控制用户会话。

但它最核心的抽象只有一个：**单元（unit）**。systemd 把系统里所有可管理的东西都建模成单元，用 `xxx.unit` 的后缀区分类型：

| 单元类型 | 后缀 | 描述什么 |
|---|---|---|
| service | `.service` | 一个进程或一组进程 |
| socket | `.socket` | 一个监听套接字（用于 socket 激活） |
| target | `.target` | 一组单元的集合，等价于老式的运行级别 |
| mount | `.mount` | 一个挂载点 |
| timer | `.timer` | 定时器，替代 cron |
| path | `.path` | 文件系统路径变化 |
| slice | `.slice` | cgroup 的层级节点 |
| scope | `.scope` | 外部创建的进程组 |

所有单元都在同一个依赖图里。systemd 的启动过程，本质上就是**按依赖图求值 + 并行执行**。

> 理解 systemd 的关键是放弃"启动是一个线性脚本"的心智模型。`/etc/init.d/` 时代是顺序执行一串脚本，systemd 是一个**声明式**的求解器：你声明"这个服务需要网络和文件系统，启动后要触发某个 target"，它自己算出一个能并行的执行顺序。

## 单元文件长什么样

一个典型的服务单元：

```ini
[Unit]
Description=Ling API server
Documentation=https://example.com/docs
After=network-online.target
Wants=network-online.target
RequiresMountsFor=/var/lib/ling

[Service]
Type=notify
ExecStart=/usr/local/bin/ling-server --config /etc/ling/config.yaml
ExecReload=/bin/kill -HUP $MAINPID
Restart=on-failure
RestartSec=2s
User=ling
Group=ling
WorkingDirectory=/var/lib/ling
LimitNOFILE=65536
Environment="LING_ENV=prod"

[Install]
WantedBy=multi-user.target
```

三段各管一件事：`[Unit]` 描述身份与依赖，`[Service]` 描述进程怎么跑，`[Install]` 描述"enable 时挂到哪个 target 下"。

`Type=` 是第一个容易踩的坑：

| Type | systemd 如何判断启动完成 | 适用场景 |
|---|---|---|
| `simple` | `fork` 后立刻认为启动完成 | 前台进程（默认） |
| `exec` | `execve` 成功即完成 | 与 simple 类似，更准确 |
| `forking` | 父进程退出即完成 | 传统后台守护进程 |
| `oneshot` | 进程退出才算完成 | 一次性脚本，常配 `RemainAfterExit` |
| `notify` | 收到 `sd_notify(READY=1)` | 现代守护进程，最准确 |
| `dbus` | 在 D-Bus 上注册成功 | D-Bus 服务 |
| `idle` | 所有任务完成后再启动 | 避免拖慢启动 |

`Type=simple` 的问题在于：进程 `fork` 出来那一刻 systemd 就认为它启动好了，可它可能还要连数据库、加载配置、几分钟后才开始监听。这期间如果别的服务 `After=` 它，就会在它还没就绪时被启动。`Type=notify` 让进程自己说"我好了"，是最可靠的方式，代价是程序要集成 `sd_notify`。

## 依赖关系：Requires 与 After 的区别

这是 systemd 里最容易被误解的一组概念：

- **`Requires=`**：强依赖。被依赖的单元启动失败，本单元也不启动。但它**不规定顺序**。
- **`Wants=`**：弱依赖。启动失败不影响本单元，只是记录一条警告。
- **`After=`**：只规定**顺序**，不建立依赖。如果被依赖的单元没被启用，`After=` 什么也不做。
- **`Before=`**：反向顺序。
- **`BindsTo=`**：比 Requires 更强，被依赖单元停止时本单元也停。
- **`PartOf=`**：重启/停止时向上传播。

所以"我的服务要在网络之后启动"的正确写法是 `After=network-online.target` **加上** `Wants=network-online.target`——前者管顺序，后者管"把它拉起来"。只写 `After=` 是最常见的错误：网络单元根本没启用，`After` 就形同虚设。

> 依赖图可以用 `systemd-analyze` 可视化。`systemd-analyze critical-chain` 给出启动耗时最长的链条，`systemd-analyze plot > boot.svg` 画出时间轴，`systemd-analyze dot` 输出依赖图。这些工具比读单元文件快得多。

## target 与启动事务

`target` 是"一组单元的集合"，相当于老式的运行级别。常用的有：

| target | 对应 | 含义 |
|---|---|---|
| `poweroff.target` | runlevel 0 | 关机 |
| `rescue.target` | runlevel 1 | 单用户，只挂根 |
| `multi-user.target` | runlevel 3 | 多用户无图形 |
| `graphical.target` | runlevel 5 | 图形界面 |
| `reboot.target` | runlevel 6 | 重启 |

`systemctl isolate multi-user.target` 会停掉不属于这个 target 的单元并启动需要的，等价于切换运行级别。`systemctl default` 切到默认 target。

启动时 systemd 创建一个**事务（transaction）**：从 `default.target` 出发，沿依赖图收集所有需要启动的单元，检查冲突（比如两个服务抢同一个端口），然后并行执行。事务失败会整体回滚——这就是为什么 `systemctl start` 失败时你可能会看到一串"被牵连"的错误。

```bash
# 分析启动耗时
systemd-analyze
systemd-analyze blame | head -15          # 按耗时排序
systemd-analyze critical-chain            # 关键路径
systemd-analyze verify /etc/systemd/system/foo.service  # 语法检查

# 查看单元状态与依赖
systemctl status nginx
systemctl list-dependencies nginx --reverse
systemctl cat nginx                       # 显示所有生效的片段
systemctl show nginx -p MainPID -p ActiveState -p FragmentPath

# 重新加载配置并重启服务
systemctl daemon-reload
systemctl restart nginx
journalctl -u nginx -n 50 --no-pager
```

`systemctl cat` 显示的是**合并后**的单元文件：`/etc/systemd/system/` 下的覆盖 `/usr/lib/systemd/system/` 下的，drop-in 片段（`foo.service.d/*.conf`）追加在后面。改单元文件之后必须 `systemctl daemon-reload`，否则 systemd 还在用旧的缓存。

## cgroup、socket 激活与沙箱

systemd 为每个单元创建一个 cgroup，服务进程及其所有子进程都在里面。这让资源控制变成单元文件里的几行：`CPUQuota=200%`、`MemoryMax=1G`、`TasksMax=512`。`systemctl status` 里看到的 `Memory:`、`CPU:` 就是从这个 cgroup 读的。

**socket 激活**是 systemd 最有意思的设计之一：systemd 先监听端口，等第一个连接到来时才启动对应的服务，并把已经 listen 的 fd 通过 `$LISTEN_FDS` 传过去。好处是服务可以按需启动、重启时连接不丢（socket 还在），坏处是调试起来有点绕——`ss -ltnp` 看到的监听进程是 systemd 而不是你的服务。

**沙箱**通过一组指令实现：`ProtectSystem=strict`（把 `/usr`、`/boot` 挂成只读）、`ProtectHome=yes`（隐藏 `/home`）、`PrivateTmp=yes`（独立 `/tmp`）、`NoNewPrivileges=yes`（禁止提权）、`PrivateDevices=yes`（隐藏设备节点）、`SystemCallFilter=@system-service`（seccomp 过滤）。这些选项都是基于 namespace 和 seccomp 的，几乎零成本。

顺带说一句 systemd 与 cgroup 的关系：每个单元对应一个 cgroup，子进程自动继承，所以 `CPUQuota=`、`MemoryMax=` 这些资源限制是作用在整棵进程树上的。这一点比传统 init 脚本强得多——老式脚本里 `ulimit` 只能管到当前 shell，`setsid` 出去的后台进程就管不到了。要确认某个服务实际用了多少资源，看 `systemctl status` 底部的 `Memory:` 和 `CPU:` 即可，数据直接来自 cgroup 的统计文件。

## 常见坑

- **改了单元文件没 `daemon-reload`**：`systemctl restart` 还是用旧配置。这是 systemd 用户最常见的问题。
- **`enable` 和 `start` 是两件事**：`enable` 只创建符号链接决定开机启动，`start` 才是立刻运行。`systemctl enable --now foo` 两者一起做。
- **`Type=forking` 但程序不 fork**：systemd 会一直等到超时（默认 90 秒）然后杀掉进程。反过来，前台程序写成 `Type=forking` 会让 systemd 以为它立刻就绪了。
- **`ExecStart` 里不能用 shell 语法**：`ExecStart=/bin/sh -c 'cmd && cmd2'` 可以，但 `ExecStart=cmd1 && cmd2` 不行。重定向也不支持，要用 `sh -c`。
- **`Restart=` 的默认值是 `no`**：服务崩了不会自动起来。生产服务一般设 `Restart=on-failure` 或 `always`，并配 `StartLimitBurst` 防止无限重启。
- **`$MAINPID` 在 `ExecStartPre` 里不可用**：它只在服务启动后才有值。
- **日志被 rate limit 截断**：`journalctl` 里出现 `Suppressed N messages` 是因为默认的日志限速（`RateLimitIntervalSec`、`RateLimitBurst`），高频日志场景要调大。
- **`systemctl stop` 之后端口还在被占**：可能是 socket 激活的监听器还在，要 `systemctl stop foo.socket`。

> 排查 systemd 问题有一个固定顺序：`systemctl status` 看退出码 → `journalctl -u` 看日志 → `systemd-analyze verify` 查单元语法 → `systemd-analyze critical-chain` 查顺序。四步能覆盖绝大多数"服务起不来"的情况。

## 参考资料

- systemd 官方手册：`systemd.unit(5)`、`systemd.service(5)`、`systemd.exec(5)`、`systemd.target(7)`
- systemd 项目文档：https://www.freedesktop.org/software/systemd/man/latest/
- 《systemd for Administrators》系列文章（Lennart Poettering）
- `systemd-analyze(1)`、`journalctl(1)` 手册页
