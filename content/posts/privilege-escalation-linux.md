---
title: Linux 提权路径与加固
slug: privilege-escalation-linux
date: 2026-10-20
description: 提权多来自配置疏忽而非内核漏洞：SUID 程序、sudo 规则、可写服务与过度授权的定时任务都是常见入口。
category: 信息安全
tags: [提权, Linux, 安全加固]
---

拿下一个低权限账号之后，下一步通常是往 root 走，而多数成功案例靠的不是内核漏洞，是配置上的疏忽。一个被授予 sudo 权限的编辑器、一个可写的服务单元、一个目录权限没收紧的定时任务，都足以等价于全权。这篇按路径类别盘点 SUID 程序与文件能力、sudo 规则的细节、服务与 PATH 劫持、凭证泄露，并给出可逐项核对的加固清单。

## 提权的目标是什么

拿到一个普通 shell 之后，攻击者的下一步通常是提权到 root，或者至少拿到另一个更有权限的用户。原因很直接：普通用户能读的文件、能访问的网络、能改的服务都受限，root 或具备 `sudo` 权限的账号才能改系统配置、读凭证、装持久化。

提权路径可以分成三类：**内核与驱动漏洞**（需要版本匹配，成功率看运气）、**系统配置疏忽**（占绝大多数）、**凭证泄露**（私钥、配置文件里的口令、云实例元数据里的令牌）。加固的重点应该是第二类和第三类，因为它们的可控性最高。

| 路径类别 | 常见形态 | 加固方向 |
|---|---|---|
| SUID/SGID 程序 | 第三方程序保留 SUID、可被参数注入 | 最小化 SUID 集合，定期审计 |
| sudo 规则 | `NOPASSWD`、通配符、可执行任意命令 | 精确到子命令与参数 |
| 定时任务 | 脚本可写、目录可写、PATH 被劫持 | 脚本与目录权限收敛 |
| 服务与套接字 | systemd 单元可写、socket 激活 | 单元文件权限与 `NoNewPrivileges` |
| 凭证泄露 | 明文口令、私钥、历史记录、环境变量 | 权限收敛 + 密钥托管 |
| 内核漏洞 | 版本落后 | 及时更新，启用缓解机制 |

## SUID 与文件能力

SUID 位让程序以文件属主身份运行。给普通程序设 SUID root 是危险操作，因为程序内部的任何行为都会被放大成 root 行为。审计时先看系统上所有 SUID/SGID 文件，再逐个判断是否必要。

```bash
sudo find / -xdev \( -perm -4000 -o -perm -2000 \) -type f -print 2>/dev/null
sudo getcap -r / 2>/dev/null
sudo find / -xdev -perm -4000 -type f -newermt '7 days ago' 2>/dev/null
```

三条命令依次是：列出全部 SUID/SGID 文件（排除伪文件系统）、列出文件能力、筛出最近七天新增的 SUID 文件用于发现后门。

除了 SUID，还有文件能力（capabilities）。`CAP_SETUID`、`CAP_DAC_OVERRIDE`、`CAP_SYS_ADMIN` 这些能力赋予程序特定特权，粒度比 root 细。但同样危险：一个带 `cap_setuid+ep` 的可执行文件如果可被普通用户写入或能被脚本调用，就等价于 root。注意 `CAP_SYS_ADMIN` 在容器语境下几乎等于全权，不该给业务容器。

> 审计 SUID 的正确心态不是「找可疑文件」，而是「列出所有特权程序并问它们为什么需要特权」。默认存在的程序也值得复查，很多发行版默认装的东西在服务器上根本用不到。

## sudo 规则的细节

`/etc/sudoers` 里常见的宽松写法是 `user ALL=(ALL) NOPASSWD: /usr/bin/vim`。看起来只放了一个编辑器，但 `vim` 可以执行 shell 命令，等价于全权。同理，`find`、`awk`、`less`、`python`、`tar` 这类能执行命令或读写任意文件的程序，只要被授予 sudo 权限，就等于 root。

`sudo` 还有几个容易被忽略的机制：

- 通配符匹配是前缀匹配，`/usr/bin/systemctl status *` 里 `*` 可以包含空格和额外参数，容易被绕过。
- `sudo` 默认保留部分环境变量，`LD_PRELOAD`、`LD_LIBRARY_PATH` 在 `env_keep` 里时会被保留，可能被用来注入库。
- `sudo` 的 `secure_path` 若未设置，PATH 里的可写目录会导致命令被替换。
- `sudo -l` 输出的规则要逐条读，看到 `(ALL : ALL) ALL` 就是完全授权。

加固做法：只授权具体的子命令，禁止 shell 与编辑器，设置 `Defaults secure_path`、`Defaults !env_keep` 里删掉 `LD_*`，并且对需要 sudo 的脚本用固定参数而不是通配。

## 服务、定时任务与 PATH

systemd 单元文件如果可被普通用户写入，就能把 `ExecStart` 改成任意命令，重启服务后以服务身份执行——如果服务以 root 运行，就是提权。所以 `/etc/systemd/system`、`/lib/systemd/system`、以及 `/etc/systemd/system/*.service.d` 这些目录的写权限要收敛。

定时任务同理。cron 的脚本如果是 root 任务但脚本文件可写，攻击者改脚本即可。目录可写更危险：cron 会执行目录里的所有脚本，任意新增文件都会被执行。`/etc/cron.d`、`/etc/cron.hourly` 这类目录要保证只有 root 可写。

PATH 劫持是同一思路的变体：服务脚本里写了 `tar -xzf ...` 而不是 `/usr/bin/tar -xzf ...`，且 PATH 里前置了可写目录（比如脚本所在目录或 `/tmp`），攻击者放一个同名的 `tar` 就能被 root 执行。

```text
常见的可写目录误配置（应逐项检查）：
/etc/cron.d            应为 root:root 0755
/etc/cron.hourly       应为 root:root 0755
/etc/systemd/system    应为 root:root 0755
/tmp                   应为 1777，但不应被服务脚本前置进 PATH
/opt/app/config        业务目录，若含服务配置则不能对普通用户可写
```

## 凭证泄露与密钥处理

配置文件里的明文口令是提权最快的路径。常见位置包括 `/etc` 下的服务配置、应用目录的 `.env`、用户家目录的 `.bash_history`、`~/.ssh/` 的私钥、以及通过 `ps` 可见的命令行参数。

处理原则：配置文件权限收敛到 0600 且属主为服务账号，口令从环境变量或密钥管理服务注入而不是写进仓库，私钥必须有口令保护且权限 0600，日志与历史记录里不出现凭证。云实例上还要限制元数据服务（启用 IMDSv2），否则一次 SSRF 就能拿到实例角色令牌。

> 权限收敛有一个容易忽略的陷阱：`chmod 600` 只保护文件本身，如果父目录对普通用户可写，攻击者可以删除并重建同名文件。目录权限和文件权限必须一起检查。

## 缓解机制与运行时加固

内核层面的防护在现代发行版上基本默认开启，但值得确认：`kernel.randomize_va_space=2`（ASLR）、`kernel.yama.ptrace_scope=1`（限制 ptrace）、`kernel.dmesg_restrict=1`、`fs.protected_symlinks=1`、`fs.protected_hardlinks=1`。这些不阻止提权，但提高利用难度。

systemd 提供了一组沙箱化选项，可以直接用在业务服务上：`NoNewPrivileges=yes` 禁止进程获得新特权（也就废掉了 SUID 提权）、`ProtectSystem=strict` 只读挂载系统目录、`ProtectHome=yes` 隐藏家目录、`PrivateTmp=yes` 独立临时目录、`RestrictAddressFamilies` 限制网络族。这些配置对普通服务几乎没有兼容性成本，收益很大。

容器环境下要特别注意：不要在容器里挂 `docker.sock`，不要给 `CAP_SYS_ADMIN`，不要让容器以 `privileged` 模式运行，不要把宿主目录以读写方式挂进去。容器内的 root 往往是宿主机的风险来源。

## 加固清单

- 建立 SUID/SGID 与 capabilities 基线，新增项需评审。
- sudo 规则精确到子命令，禁止 shell、编辑器与通配符授权。
- `Defaults secure_path`，`env_keep` 中移除 `LD_*`。
- 收敛 cron 目录、systemd 单元目录、应用配置目录的写权限。
- 脚本内使用绝对路径调用外部命令，不依赖 PATH。
- 配置文件 0600、属主为服务账号；私钥加口令。
- 启用 `NoNewPrivileges`、`ProtectSystem` 等 systemd 沙箱选项。
- 关闭不必要的元数据访问，启用 IMDSv2。
- 定期核对内核安全参数与更新状态。

## 参考资料

- NIST SP 800-123 · Guide to General Server Security
- CIS Benchmarks · Linux 发行版安全基线
- systemd 官方文档 · `systemd.exec` 沙箱与权限选项
- MITRE ATT&CK · T1548 Abuse Elevation Control Mechanism
