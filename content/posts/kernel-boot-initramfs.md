---
title: 内核启动与 initramfs
slug: kernel-boot-initramfs
date: 2026-10-18
description: 从 bootloader 交权到 init 执行，内核启动经历了什么。讲清 initramfs 为何存在，以及打包与切换根的过程。
category: 操作系统
tags: [内核, 启动, initramfs]
---

机器启动到一半忽然没有任何输出，或者内核报错说找不到根文件系统，这类故障的线索往往埋在启动的最初几秒里。从上电到第一个用户态进程，控制权在固件、bootloader、内核与内存中那个临时文件系统之间依次交接，每一环只负责一件事。为什么非要准备一个 initramfs、它里面该打包哪些模块、挂好真正的根以后又怎样切过去，理清这条路径，启动失败就不再只能靠猜。

## 从上电到 init 的路径

一台 Linux 机器启动要经过好几个阶段，每个阶段只做一件事，然后交给下一个：

| 阶段 | 执行者 | 主要工作 |
|---|---|---|
| 固件 | UEFI / BIOS | 初始化内存、枚举设备、加载 bootloader |
| bootloader | GRUB / systemd-boot | 读取内核与 initramfs，把控制权交给内核 |
| 内核解压与初始化 | `arch/x86/boot/` → `start_kernel` | 建立页表、初始化内存管理、调度器、中断 |
| 挂载根文件系统 | 内核 + initramfs | 找到并挂载真正的根 |
| 用户态 | `/sbin/init` | 启动服务、建立会话 |

`start_kernel()` 里的调用顺序体现了依赖关系：`setup_arch()` 探测架构细节，`mm_init()` 建立内存管理，`sched_init()` 初始化调度器，`init_IRQ()` 建立中断，`rest_init()` 创建 PID 1（`kernel_init`）和 PID 2（`kthreadd`）。之后内核线程 `kernel_init` 负责挂载根文件系统并 `execve("/sbin/init")`。

`setup_arch()` 做的事情比想象的多：它要解析 bootloader 传过来的启动参数（x86 上是 `boot_params` 结构，ARM 上是设备树），建立初始的页表映射（在内核真正接管内存管理之前，`early_mem` 用的是静态的映射表），以及从设备树或 ACPI 表里读出物理内存的布局。这些信息决定了内核能管理多少内存、哪些区域要保留给固件，出错的话往往表现为"启动到一半就没有输出了"。

> 一个常见的误解是"内核启动完就执行 `/sbin/init`"。实际上 `kernel_init` 是内核线程，它先尝试挂载根文件系统，失败时如果配置了 `CONFIG_BLK_DEV_INITRD` 就会退回 initramfs 里的 `/init`，成功后再从真实根里执行 init。这段"退回"的逻辑是很多启动失败场景的关键。

## initramfs 为什么存在

内核要挂载根文件系统，需要能读这个文件系统——这意味着它需要对应的**存储驱动**（SATA、NVMe、virtio-blk）和**文件系统驱动**（ext4、xfs、btrfs、LVM、LUKS 加密层）。问题在于：这些驱动不可能全部编译进内核，尤其是一些发行版把驱动做成模块，而模块文件本身存放在根文件系统里——这成了鸡生蛋问题。

initramfs 的解法是：**在内存里先放一个最小文件系统**，里面只有加载根文件系统所需的驱动模块和工具，内核先挂它，用它加载驱动、解密磁盘、激活 LVM，最后再切到真正的根。

| 方案 | 格式 | 特点 |
|---|---|---|
| initrd（老） | 块设备镜像（ext2 压缩） | 需要 `ramdisk` 驱动，已废弃 |
| initramfs（新） | cpio 归档，可再压缩 | 直接展开成 `tmpfs`，无需块设备 |
| dracut | 工具 | RHEL/Fedora 系，按需生成 |
| mkinitcpio | 工具 | Arch 系，配置驱动钩子 |

`initramfs` 本质是一个 **gzip 压缩的 cpio 归档**，内核的 `populate_rootfs()` 把它解压到 `rootfs`（一个 `tmpfs` 或 `ramfs`）。所以它是文件系统，不是块设备——这也意味着修改它不需要 `mount -o loop`。

这里有个容易混淆的细节：`initrd` 和 `initramfs` 在启动参数里都写作 `initrd=`，但内核处理方式完全不同。老的 `initrd` 是一个真实的块设备镜像，内核要挂载它、把它当临时根；`initramfs` 是归档，内核直接解压成目录树。现在几乎所有发行版都用后者，只有很老的系统或某些嵌入式场景还在用前者。

## 打包与检查 initramfs

```bash
# 查看一个 initramfs 的内容（cpio 解包到临时目录）
mkdir -p /tmp/initrd && cd /tmp/initrd
zcat /boot/initramfs-$(uname -r).img | cpio -idmv 2>/dev/null
ls -l init

# 或者不解包，只列出
zcat /boot/initramfs-$(uname -r).img | cpio -t 2>/dev/null | head -20

# 重新生成（不同发行版命令不同）
sudo dracut --force                    # RHEL / Fedora / openSUSE
sudo mkinitcpio -P                     # Arch
sudo update-initramfs -u -k all        # Debian / Ubuntu

# 查看内核命令行（initramfs 里 /proc/cmdline 的来源）
cat /proc/cmdline
```

内核命令行里的 `root=`、`rootfstype=`、`rd.luks.uuid=`、`rd.lvm.lv=` 这些参数，由 bootloader 从 GRUB 配置里读出来传给内核，再由内核转交给 initramfs 里的 `/init` 脚本解析。`/proc/cmdline` 是所有阶段的共同输入。

```text
# 一个典型的 GRUB 菜单项
menuentry 'Linux' {
    linux /vmlinuz root=UUID=3f2b... ro quiet
    initrd /initramfs.img
}
```

## 切换到真实根

initramfs 里的 `/init` 脚本（或 systemd 的 `initrd-switch-root.service`）做的事情大致是：

1. 解析 `/proc/cmdline`，找到 `root=` 指定的设备；
2. 加载需要的模块（`modprobe nvme`、`modprobe ext4`）；
3. 如果配置了加密，调用 `cryptsetup luksOpen`；
4. 如果配置了 LVM/RAID，激活它们；
5. 挂载真实根到 `/sysroot`；
6. 清理并 `exec` 到 `/sysroot/sbin/init`。

第 6 步在 systemd 上叫 `switch_root`：它把 `/sysroot` 挂载成新的根，然后 `chroot` 并 `exec`。**注意切换之后，initramfs 里的东西就不在了**——所以依赖 initramfs 里某个脚本或配置的调试手段，必须在切换之前完成。

`switch_root` 的实现有三个要点：把旧根的挂载点全部移走（`MS_MOVE`），把 `/sysroot` 挂到 `/`，再 `chroot` 过去。如果旧根上还有进程在用（比如某个内核线程持有引用），切换会失败并报 `Device or resource busy`。这也是为什么 initramfs 里的脚本在切换前必须清理干净自己起的后台进程。

```bash
# 在 initramfs 调试 shell 里检查根文件系统
cat /proc/cmdline
ls /sysroot
cat /sysroot/etc/fstab
blkid
# 手动挂载试试，看报什么错
mount -o ro /dev/nvme0n1p2 /mnt
```

> 排查启动失败最有效的手段是给内核命令行加 `rd.break`（RHEL 系）或 `break=bottom`（Debian 系），让 initramfs 停在切换前，进入一个调试 shell。此时 `/sysroot` 已经挂载好，可以检查 `/sysroot/etc/fstab`、`/sysroot/etc/crypttab` 这些配置。

对嵌入式系统来说还有第三种形态：**initramfs 就是最终的根文件系统**。内核命令行不传 `root=`，initramfs 里的 `/init` 直接作为 PID 1 运行，整个系统跑在 `tmpfs` 上。BusyBox 的 buildroot、Yocto 生成的镜像很多是这种结构。此时"切换到真实根"这一步根本不存在，省掉了一次挂载和 `chroot`，代价是内存占用固定、改动不持久——要持久化得再挂一块 flash 分区。

## 常见坑

- **`initramfs` 里缺驱动**：换了一块新 NVMe 盘后无法启动，报 `Unable to find root device`。原因是新驱动没打进 initramfs，得用 `dracut --add-drivers nvme` 重新生成，或者进 live 环境修复。
- **`root=` 用了设备名**：`root=/dev/sda1` 在设备顺序变化时会指向别的盘。用 `root=UUID=...` 或 `root=LABEL=...`。
- **加密与 LUKS2**：新版本 `cryptsetup` 默认用 LUKS2 格式，老版本的 initramfs 可能不支持，需要升级或显式 `--type luks1`。
- **`rd.break` 之后要重新打标签**：如果在调试 shell 里改了文件，SELinux 的上下文标签会丢，重启后可能起不来。要在退出前 `touch /.autorelabel`。
- **内核参数位置**：`ro`/`rw` 影响根文件系统挂载时是否只读；`quiet` 只减少日志，不影响行为；`loglevel=7` 能看到更多早期日志。
- **`/boot` 单独分区时忘了装内核**：内核和 initramfs 都放在 `/boot`，空间不足会导致更新内核时 initramfs 生成失败而静默跳过。
- **固件里的启动项与实际内核不同步**：`efibootmgr -v` 能看到 UEFI 启动项指向的 `.efi` 文件，升级后如果 bootloader 没更新，机器可能还在启动旧内核。这个现象很容易被误判成"新内核没生效"。
- **`console=` 只写一个**：内核支持多个 `console=` 参数，日志会同时输出到所有列出的控制台。只写 `console=tty0` 时串口没有输出，这在无头服务器上会让人以为机器没起来。

> 如果机器卡在启动阶段，`earlyprintk=serial,ttyS0,115200` 和 `console=ttyS0` 能让早期内核日志从串口输出——这是虚拟机和无头服务器排障的标准做法，比看屏幕上的光标快得多。

## 参考资料

- Linux 内核文档：`Documentation/admin-guide/initrd.rst`、`Documentation/driver-api/early-userspace/early_userspace_support.rst`
- 《Linux 内核设计与实现》（Robert Love）· 第 5 章 系统调用、第 17 章 设备与模块（启动相关）
- dracut 文档：`man dracut.cmdline`（内核命令行参数的权威说明）
- Bootlin 的 Linux 启动流程文章：https://bootlin.com/doc/training/linux-kernel/
