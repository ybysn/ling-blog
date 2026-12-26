---
title: Linux 权限模型：从 rwx 到 SELinux
slug: linux-permission-selinux
date: 2026-10-17
description: rwx 只能回答"谁能访问"，回答不了"这个进程该不该访问"。从 mode 位、capability 到 SELinux 的类型强制，讲清权限模型的三次扩展。
category: 操作系统
tags: [权限, SELinux, Linux]
---

一个被攻破的 nginx 进程，只要它的有效 UID 落在某个组里，就能读走别的组员才该看的文件——rwx 只认识"谁在访问"，不认识"这个进程本来该干什么"。缺口就是这样被 capability、ACL 与 SELinux 一层层补上的。三种模型各自锁住什么、怎样叠加，以及权限被拒绝时该从哪里查，是下面要过的几关。

## rwx：最基础也最不够用

Linux 的文件权限是九个位加三个特殊位。九个位分成三组（属主、属组、其他人），每组三个（读、写、执行）。这套模型 1970 年代设计，至今仍然是文件访问控制的骨架。

| 位 | 含义 | 对目录的特殊语义 |
|---|---|---|
| `r` | 读 | 列出目录内容 |
| `w` | 写 | 创建/删除目录内的文件 |
| `x` | 执行 | 进入目录（cd）、访问其中文件 |
| `s`（setuid/setgid） | 执行时临时获得属主/属组身份 | 目录上的 setgid 让新建文件继承组 |
| `t`（sticky） | 只有属主能删除 | `/tmp` 就靠它防止互相删除 |

这套模型的第一个缺陷是**粒度只有三层**：一个文件只能属于一个属主、一个属组。想表达"Alice 可写、Bob 可读、Carol 完全不能访问"，就得用 ACL（`setfacl`）了。

第二个缺陷更根本：**rwx 不区分"谁在访问"**。`/etc/shadow` 的权限是 `0640 root:shadow`，这意味着任何在 `shadow` 组里的进程都能读——哪怕这个进程是刚从公网收了个上传文件、被 RCE 的 nginx。传统权限模型只知道"进程的有效 UID 是什么"，不知道"这个进程本来应该干什么"。

> rwx 的回答是"谁可以访问这个文件"，安全模型真正要问的是"这个进程应不应该访问这个文件"。前者是主体-客体的一对一关系，后者要看整个系统的运行上下文。这个差距就是 SELinux 存在的原因。

## capability：把 root 拆开

第三个扩展是 capability。传统 Unix 里 UID 0 拥有全部特权，一个 `ping` 需要 root，于是它要么是 setuid 程序，要么就要求用 root 运行。capability 把 root 的特权拆成几十个独立的位：

```bash
# 查看一个二进制文件的 capability
getcap /usr/bin/ping

# 给程序单独授予"绑定低端口"的权限，而不需要 root
sudo setcap 'cap_net_bind_service=+ep' /usr/local/bin/myserver
getcap /usr/local/bin/myserver

# 查看当前进程的 capability 集
grep Cap /proc/self/status
# CapInh / CapPrm / CapEff / CapBnd / CapAmb 五个集合

# 用 capsh 解码
capsh --decode=0000000000003000
```

capability 的五个集合各有用处：`CapEff` 是当前生效的，`CapPrm` 是允许的，`CapBnd` 是上限（drop 之后就再也拿不回来），`CapInh` 是 exec 时能继承的，`CapAmb` 是非特权程序保留的能力。容器技术（Docker 的 `--cap-drop`）就是靠这个限制容器内 root 的能力。

但 capability 依然不解决问题：它只约束了"能做什么类型的操作"，没有约束"能操作哪个对象"。一个进程有 `CAP_DAC_OVERRIDE`，就能读写任意文件——这正是 SELinux 要补的那一环。

## SELinux：类型强制

SELinux 是 **MAC（Mandatory Access Control，强制访问控制）** 的实现，核心思想是：**每个进程和每个文件都有一个安全标签（context），访问是否允许由一张策略表决定，而不是由文件的属主决定**。

标签的格式是 `user:role:type:level`，日常打交道的主要是第三个字段 type：

```text
# 查看文件的安全上下文
ls -Z /etc/passwd
# -rw-r--r--. root root system_u:object_r:passwd_file_t:s0 /etc/passwd

# 查看进程的上下文
ps -eZ | grep nginx
# system_u:system_r:httpd_t:s0   1234 ?  00:00:00 nginx

# 查看端口、网络接口的上下文
sudo semanage port -l | grep http
sudo semanage fcontext -l | head
```

规则形如"允许 `httpd_t` 读 `httpd_sys_content_t` 类型的文件"（`allow httpd_t httpd_sys_content_t:file { read open getattr };`）。这条规则的含义是：nginx 只能读被标成"Web 内容"的文件，即使这个文件权限是 777、即使 nginx 以 root 运行。

这个模型的威力在于：**它把"提权之后能做什么"限制住了**。攻击者拿到 root 也只是拿到 `httpd_t` 这个域的 root，读不了 `/etc/shadow`（类型是 `shadow_t`），连不上数据库端口（没有对应的 `allow` 规则）。这就是为什么 SELinux 常被称作"一个漏洞利用的减速带"。

策略的加载方式是编译后的二进制模块：`semodule -l` 列出已加载的策略模块，`semodule -i mypolicy.pp` 安装一个。写策略的完整流程是"先收集 AVC 拒绝记录 → 用 `audit2allow` 生成规则 → 人工审核 → 编译成模块"，中间那步人工审核不能省。`sealert` 是 RHEL 系提供的图形化分析工具，能把 AVC 记录翻译成可读的建议，适合初学者对照着看。

| 模式 | 行为 | 用途 |
|---|---|---|
| Enforcing | 拒绝并记录到 audit 日志 | 生产 |
| Permissive | 只记录不拒绝 | 调试策略 |
| Disabled | 完全关闭 | 编译期决定，运行时不建议 |

## ACL：在 rwx 之外加一层

ACL（Access Control List）是传统权限模型的补丁，允许给单个用户或组单独授权：

```bash
# 给用户 alice 单独加读写权限
setfacl -m u:alice:rw /var/log/app.log

# 给组 dev 加读权限，并设置默认 ACL（目录内新建文件自动继承）
setfacl -m g:dev:r /srv/data
setfacl -d -m g:dev:rwX /srv/data

# 查看（输出里带 + 号的文件就是有 ACL 的）
getfacl /var/log/app.log
ls -l /var/log/app.log
```

ACL 的存储方式是在 inode 的扩展属性里加 `system.posix_acl_access`，所以支持 xattr 的文件系统（ext4、xfs、btrfs）都能用。注意 `X` 权限位（大写）表示"仅当该文件可执行或该目录时给 x"，在批量授权目录时比 `x` 安全得多。

ACL 的局限也很明显：它仍然只回答"谁"，不回答"哪个程序"；它还会让权限的推理变得困难——`ls -l` 显示的 group 位其实是 `mask` 位，而不是真实的组权限，这是很多人看 ACL 文件时困惑的原因。

## 常见坑与调试

- **改了文件位置导致服务起不来**：把网站根目录从 `/var/www` 挪到 `/data/www`，文件类型还是 `var_t` 或 `default_t`，nginx 就访问不了。修复要两步：`semanage fcontext -a -t httpd_sys_content_t '/data/www(/.*)?'` 再 `restorecon -Rv /data/www`。**注意 `chcon` 只是临时改，`restorecon` 会把它改回去**。
- **`getenforce` 与 `setenforce 0`**：前者查当前模式，后者临时切到 permissive。切到 permissive 能让服务跑起来，但**不要就这么放着**——用 `ausearch -m avc -ts recent` 看被拒绝的操作，把策略补齐再切回 enforcing。
- **audit 日志里的 AVC 记录**：`ausearch -m avc -ts today` 是排查入口。`audit2allow -a` 能把 AVC 记录翻译成 allow 规则，但它生成的是"最小可用"规则，直接 `semodule -i` 装上去等于给攻击面开口子，要人工审核。
- **Docker 与 SELinux**：挂载宿主机目录要加 `:z` 或 `:Z` 后缀（`-v /data:/data:Z`），否则容器进程会拿到 `default_t` 标签而被拒绝。这个冒号后缀是最常被忘的细节。
- **SELinux 与 AppArmor 的差别**：SELinux 是标签制，策略基于类型；AppArmor 是路径制，策略写在 `/etc/apparmor.d/` 下，用文件路径匹配。AppArmor 更容易写，但路径可以绕过（硬链接、bind mount）；SELinux 更严密，但策略难写。Ubuntu 默认用 AppArmor，RHEL 系默认用 SELinux。
- **SELinux 不覆盖的东西**：它不管文件内容（那是杀毒/完整性校验的事），也不管网络流量（那是防火墙的事），也不管容器逃逸的内核漏洞。它是纵深防御的一层，不是全部。

> 判断要不要上 SELinux，看的是"这个系统的攻击面有多宽"。跑 nginx 的边缘机、跑容器集群的节点值得开；一个单用户的开发笔记本上开 SELinux 的收益远小于它带来的配置成本。但如果已经开了，就把它配好，不要停在 permissive。

## 三层模型怎么叠加

把三者放在一起看，一次文件访问要依次通过三道检查：

| 顺序 | 检查 | 不通过的表现 |
|---|---|---|
| 1 | 路径解析与目录的 `x` 位 | `EACCES`，甚至 `ENOENT`（无 `x` 时目录内容不可见） |
| 2 | 文件的 rwx 与 ACL | `EACCES` |
| 3 | 进程的 capability | `EPERM` |
| 4 | SELinux 的 `allow` 规则 | `EACCES` + audit 里一条 AVC 记录 |

顺序很重要：前面的检查失败时，后面的根本不会执行。所以"文件权限 777 还是打不开"的典型原因就落在第 4 步——SELinux 在 rwx 全通过之后又拒了一次。这时不要再去 `chmod 777`，去看 `ausearch -m avc`。

另一个常被问的问题是"能不能只用 capability 不用 SELinux"。答案是它们解决的是不同层面的问题：capability 限制的是**操作类型**（能不能挂载、能不能绑定低端口），SELinux 限制的是**对象范围**（能访问哪个文件、哪个端口）。两者是互补的，不是替代关系。

## 参考资料

- SELinux 官方文档（Red Hat 的 SELinux User's and Administrator's Guide）
- Linux man-pages：`acl(5)`、`capabilities(7)`、`getenforce(8)`、`semanage(8)`
- `ausearch(8)`、`audit2allow(8)` 手册页
- 《Linux 系统编程》或 SELinux 项目的官方 Wiki：https://github.com/SELinuxProject/selinux/wiki
