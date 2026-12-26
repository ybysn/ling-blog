---
title: 启动流程：从 UEFI 到 systemd
slug: boot-process
date: 2026-07-28
description: 按下电源后发生了什么？从 UEFI 固件、GRUB、initramfs 一路讲到 systemd 与登录 shell，附实操定位启动耗时与双系统排错方法。
category: 操作系统
tags: [启动流程, UEFI, Linux]
---

按下电源到出现登录提示，中间有十来级交接，卡在哪一级都会表现成同一句「开不了机」。这条链的设计哲学是逐级放大能力，每一级只做让下一级能跑起来的最小工作。这篇按 UEFI 固件、GRUB、内核与 initramfs、systemd 的顺序走一遍，说明安全启动的信任链怎么搭，并用 systemd-analyze 的 blame 与 critical-chain 演示怎么找出真正拖慢启动的那一段。

## 整条链路先看全

按下电源到出现登录提示，一条现代 x86 Linux 机器的启动链是：

```
电源上电
 └─ CPU 从固件入口取指（x86: reset vector；细节由主板决定）
     └─ UEFI 固件初始化硬件（PEI/DXE 阶段）
         └─ 读取 ESP 分区的启动项，装载引导程序（如 grubx64.efi）
             └─ 引导程序（GRUB）加载内核镜像与 initramfs 到内存
                 └─ 跳转内核入口，内核自解压、初始化子系统
                     └─ 挂载 initramfs，跑 init 脚本，加载存储驱动
                         └─ 挂载真实根文件系统，切换（switch_root）
                             └─ 启动 1 号进程 systemd
                                 └─ 按依赖关系拉起服务，getty 登录
```

这条链的核心设计哲学是**逐级放大能力**：每一级只做「让下一级能跑起来」的最小工作——固件只会读一个分区里的一个文件，GRUB 只会加载镜像并跳转，initramfs 只解决「根文件系统挂不上」这一个问题。理解了「每一级的最小职责」，任何一个环节卡住时都知道该看哪里。

## UEFI：取代 BIOS 的固件

UEFI（统一可扩展固件接口）不是「BIOS 的升级版程序」，而是一套全新的规范。传统 BIOS 是 16 位实模式下的遗留代码，只能寻址 1MB、只能读 MBR 分区表的第一个扇区（512B）。UEFI 的本质变化：

- **直接从 FAT 格式的 ESP（EFI 系统分区）加载可执行文件**（`.efi`），不再是「读 512 字节跳转」的黑魔法；
- **内置驱动模型**，启动前就能识别 GPT 分区、甚至网络栈（PXE、HTTP Boot）；
- **Secure Boot**：用数字签名校验引导程序，防引导链被篡改（bootkit 攻击）。Microsoft 签名 Shim，Shim 再信任各发行版的密钥，形成信任链。

```bash
# 查看当前启动模式（目录存在即 UEFI）
ls /sys/firmware/efi

# 列出固件中的启动项
efibootmgr -v

# ESP 分区与引导文件
findmnt /boot/efi      # 或 /efi、/boot
ls /boot/efi/EFI/*/    # 每个目录一个系统的引导文件
```

GPT 与 UEFI 常成对出现但**并不强制绑定**：UEFI 规范要求固件兼容 MBR 启动（很多主板叫 CSM）。现代安装建议直接纯 UEFI + GPT，MBR 分区表 2TB 上限与三主分区类型的历史包袱就没有了。双系统排错第一问永远是「现在是 UEFI 还是 Legacy 模式装的」——`ls /sys/firmware/efi` 有输出就是前者，两者的引导修复手段完全不同。

## GRUB：引导程序

GRUB 的职责：读文件系统里的内核镜像、传命令行参数、提供菜单（多系统）。它的配置是 `grub.cfg`，但**不要手改**——由 `/etc/default/grub` 生成：

```bash
# 修改默认内核参数（如关闭图形、加调试选项）后重新生成
vi /etc/default/grub
grub2-mkconfig -o /boot/grub2/grub.cfg        # RHEL 系
update-grub                                    # Debian 系

# 列出已安装内核（GRUB 能引导的全部条目）
ls /boot/vmlinuz-*
```

GRUB 菜单里按 `e` 能临时编辑内核命令行——这是恢复系统最重要的入口：加 `systemd.unit=rescue.target` 进单用户模式、`init=/bin/bash` 直接拿 shell、`rd.break` 停在 initramfs。改完 Ctrl-X 启动，只影响本次。

一个要记住的细节：GRUB 2 的文件系统驱动是只读的、子集实现，遇到不支持的特性（新文件系统版本）会退回到「块列表」模式，即直接写死块号——`grub-install` 后移动了分区就可能启动失败。看到 GRUB 报 `error: unknown filesystem`，通常用 live USB 挂载后 `grub-install --boot-directory=...` 重建。

## 内核与 initramfs：先有鸡还是先有蛋

内核镜像（vmlinuz）启动后要做一件矛盾的事：**挂载根文件系统**。但挂载需要存储驱动，驱动模块就在根文件系统的 `/lib/modules` 里。

解法是 **initramfs**：一个打包进内存的微型根文件系统，里面有全套存储驱动、LVM/cryptsetup 工具。内核先挂它，在里面把真实根设备驱动起来（解密 LUKS、激活 LVM、装配 RAID），然后 `switch_root` 换到真实根，继续启动。

```bash
# initramfs 内容
lsinitrd | head -30          # RHEL 系
lsinitramfs /boot/initrd.img-$(uname -r) | head -30   # Debian 系

# 排错时进入 initramfs 的紧急 shell
# GRUB 内核命令行加 rd.break（RHEL）或 break=mount（Debian）

# 改了存储驱动/分区后要重建
dracut --force                # RHEL 系
update-initramfs -u           # Debian 系
```

initramfs 出问题的典型症状：启动卡在 `A start job is running for /dev/disk/by-uuid/...` 然后超时进 emergency shell。原因几乎总是「UUID 变了但 GRUB/cmdline 没跟上」——克隆磁盘、更换盘符、重建分区后必踩。`blkid` 核对 UUID，改 `/etc/fstab` 与内核命令行两处。

`dmesg` 里能复盘整个内核侧过程：从 `[    0.000000]` 的固件信息、CPU 拓扑，到存储控制器探测、根设备挂载，时间戳是内核启动后秒数。**排启动问题，先读 dmesg**，再看 journalctl。

## systemd：PID 1 的现代实现

内核最后启动的第一个用户进程是 `/sbin/init`，如今主流发行版都是 **systemd**。它作为 PID 1 有三个职责：服务管理（按依赖并行拉起）、进程收割（孤儿与僵尸的最终父进程）、登录管理。

服务以 unit 文件描述，依赖关系写成 `After=`/`Requires=`/`Wants=`，systemd 据此构造**有向无环图并行启动**——这是它比串行的 SysV init 脚本快一个量级的根本原因。

```bash
# 启动耗时分析（哪个服务拖慢了启动）
systemd-analyze
systemd-analyze blame | head -10      # 按耗时排序的服务
systemd-analyze critical-chain       # 关键路径：总时长由这条链决定

# 服务管理
systemctl status nginx
systemctl list-units --type=service --state=running
journalctl -u nginx -f                # 该服务的日志（二进制 journal）

# target 是"运行级别"的现代版
systemctl get-default
systemctl isolate rescue.target      # 临时切换
```

`blame` 的输出要会读：**它只反映各服务自身耗时，不全是可优化项**。很多服务「慢」只是在等依赖（网络就绪），优化它没有意义。看 `critical-chain` 才知道哪段在关键路径上。

写自己的服务时最常见的错误是把长驻进程写成 `Type=forking` 又不写 `PIDFile`，systemd 跟踪不到主进程，`restart=always` 就失效。能前台跑的程序一律 `Type=simple`（或 `exec`），这是现代守护进程的默认形态，也是 `nginx -g 'daemon off;'`、`mongod -f` 这类写法出现在容器里的原因。

## 登录前后：还差几步

systemd 拉起 `getty@tty1`（或图形管理器 gdm/sddm），登录后才算完整。几个容易忽略的环节：

- **login shell 的初始化链**：`/etc/profile` → `~/.bash_profile`，PATH、umask 都在这里定；GUI 终端走的是 `~/.bashrc`。SSH 登录与 GUI 终端行为不一致，九成是这条链的差异；
- **SSH 免密为什么连不上**：`sshd` 对 `/home/user` 与 `~/.ssh` 的权限敏感，group writable 直接拒绝（`StrictModes`），`chmod 700 ~/.ssh; chmod 600 ~/.ssh/authorized_keys`；
- **关机也是启动的镜像**：systemd 反向停止依赖图。卡死在 `A stop job is running for ...`，多数是服务的 `ExecStop` 无响应或 `TimeoutStopSec` 默认 90s 太长，给服务加 `KillMode=mixed`、`TimeoutStopSec=10`。

## 安全启动与排错速查

Secure Boot 开启时，未签名的内核模块（DKMS 装的显卡驱动、VirtualBox 模块）加载会失败，症状是驱动「装了但不工作」，`dmesg | grep -i lock` 能看到 `Lockdown` 拒绝信息。解法要么 `mokutil --disable-validation` 一次性放行，要么签名模块，不要直接关 Secure Boot——笔记本固件验证依赖它。

排错速查表：

| 症状 | 第一步 | 常见根因 |
|---|---|---|
| 黑屏，无 GRUB | 检查 BIOS 启动项顺序与模式 | 引导项丢失/装在了 Legacy 模式 |
| GRUB 报错进 rescue | `ls` 找到可用分区 | grub.cfg 块列表失效 |
| 卡在 start job for /dev/disk | 进 emergency shell，blkid 对照 | UUID 变更 |
| 卡在 "Loading initial ramdisk" | 内核命令行加 rd.break | initramfs 缺驱动/损坏 |
| 服务一直起不来 | journalctl -u xxx -e | 配置错误或依赖未就绪 |
| 启动极慢 | systemd-analyze critical-chain | 网络等待、NTP 超时 |

## 常见坑

- **手改 grub.cfg**：下次内核更新就被覆盖，改 `/etc/default/grub` 再生成。同理改 `/etc/fstab` 前先 `cp` 备份——启动链上任何文件的笔误都是「下次重启才能发现」的炸弹，重启前务必 `findmnt --verify`。
- **在容器里理解启动**：容器里没有固件、没有 initramfs、PID 1 就是你的入口进程。容器「启动慢」与宿主开机流程无关，排查方向完全不同。
- **内核更新后 DKMS 模块缺失**：新内核没重编译模块，网卡/显卡直接失联。装模块前确认 `dkms status` 两列版本一致。
- **initramfs 空间**：/boot 分区只有 500MB 的老机器，多留两个旧内核就满，更新失败。定期 `dnf remove` / `apt autoremove` 旧内核。
- **journalctl 日志消失**：默认 journal 落在 `/var/log/journal`（持久化）或 `/run/log/journal`（重启即丢）。老机器排查要装 `systemd-journald` 持久化并重启过一次才有历史。

## 参考资料

- Linux Kernel Documentation：admin-guide/bug-hunting、initramfs
- freedesktop.org：systemd 官方文档（boot、daemon、unit 各页）
- 《Unix 环境高级编程》（APUE）第 8 章（进程关系，PID 1 与孤儿收割）
- man-pages：systemd(1)、systemd-analyze(1)、grub(8)、efibootmgr(8)
