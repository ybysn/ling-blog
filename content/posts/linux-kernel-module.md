---
title: Linux 内核模块与驱动入门
slug: linux-kernel-module
date: 2026-10-26
description: 从模块的加载卸载、init 与 exit 生命周期、符号导出与参数传递讲起，用最小字符设备驱动走通开发全流程与常见陷阱。
category: 操作系统
tags: [Linux, 内核模块, 驱动]
---

内核模块的代码与内核本体跑在同一个特权级、同一片地址空间里，一个野指针不是段错误，而是直接 panic。它本身只是一份 ELF 目标文件，由内核在运行时装进来、重定位符号后执行，靠 init 与 exit 两个函数走完生命周期。从一个最小模块走到字符设备驱动，加载卸载、符号导出、参数传递与那些容易踩的坑会依次展开。

## 模块是什么

内核模块（LKM）是能在**不重启内核**的前提下动态加载进内核的代码。它的本质是一段 ELF 目标文件，被内核的 `init_module` 系统调用映射进内核地址空间，做符号重定位后执行。

为什么需要模块？因为内核不可能把所有驱动都编译进去：一台服务器可能装了几十种网卡、几种文件系统，全编进去内核会膨胀到几百 MB，启动也慢。模块化让驱动可以按需加载，也让开发调试不必反复重启。

| 方式 | 何时生效 | 典型用途 |
|---|---|---|
| 编译进内核（`built-in`） | 启动时 | 启动必需：存储控制器、根文件系统驱动 |
| 模块（`=m`） | `modprobe` 时 | 网卡、文件系统、各类设备驱动 |
| 模块参数 | 加载时可指定 | 调优、调试开关 |

> 一个反直觉的事实是：**模块代码和内核代码运行在同一地址空间、同一个特权级**，没有内存保护。模块里一个野指针就是内核 panic，不是段错误。这也是为什么模块开发要格外小心。

## 最小可加载模块

先看骨架：

```c
// hello.c
#include <linux/init.h>
#include <linux/module.h>
#include <linux/kernel.h>

static int __init hello_init(void)
{
    pr_info("hello: loaded, jiffies=%lu\n", jiffies);
    return 0;            /* 非 0 表示加载失败，内核会回滚 */
}

static void __exit hello_exit(void)
{
    pr_info("hello: unloaded\n");
}

module_init(hello_init);
module_exit(hello_exit);

MODULE_LICENSE("GPL");          /* 不写 GPL 会污染内核，且拿不到部分导出符号 */
MODULE_AUTHOR("ling");
MODULE_DESCRIPTION("minimal module");
MODULE_VERSION("1.0");
```

配套的 `Makefile` 用 kbuild 体系，**不要自己写 gcc 命令行**：

```makefile
obj-m += hello.o
KDIR ?= /lib/modules/$(shell uname -r)/build

all:
	$(MAKE) -C $(KDIR) M=$(PWD) modules
clean:
	$(MAKE) -C $(KDIR) M=$(PWD) clean
```

`module_init` 宏在模块编译时把函数地址放进 `.initcall` 段，内核加载时按优先级调用；在编进内核时则把它放到 `.initcall6.init` 段。这是同一个宏在两种构建方式下的两种展开，也是为什么模块里的 `__init` 标记在加载完成后内存可以被释放。

同样，`__exit` 标记的函数在模块被编译进内核时会直接被丢弃——因为内置驱动的代码永远不会有卸载的机会。编译器看到这个标记就知道可以省掉它，链接脚本会把 `.exit.text` 段整段扔掉。这也解释了一个常见困惑：把模块改成内置之后，`rmmod` 就没有对象了，卸载逻辑自然也不存在。

编译产物里有两个文件值得认识：`hello.ko` 是最终模块，`hello.mod.o` 是模块元数据（`struct module` 的实例），后者由 `modpost` 阶段生成。`modinfo hello.ko` 读到的 `license`、`author`、`vermagic` 都来自这里，而 `vermagic` 里带着内核版本、SMP 与抢占配置，这就是版本不匹配时 `insmod` 拒绝加载的依据。

```bash
# 编译、加载、查看、卸载
make
sudo insmod hello.ko
lsmod | grep hello
dmesg | tail -5
sudo rmmod hello
# 带依赖解析的加载方式，会自动加载依赖模块
sudo modprobe hello
```

## 模块的生命周期与状态

模块在内核里对应 `struct module`，关键字段包括 `init`、`exit`、`refcnt`（引用计数）、`list`（全局模块链表）。生命周期可以概括为：

| 阶段 | 触发 | 内核动作 |
|---|---|---|
| 加载 | `init_module(2)` | 分配内存、重定位、调用 `init` 函数 |
| 使用 | 被其它模块引用 | `refcnt` 递增 |
| 卸载 | `delete_module(2)` | 检查 `refcnt` 是否为 0，调用 `exit`，释放内存 |

`rmmod` 报 `Module is in use` 就是 `refcnt` 不为 0：有别的模块依赖它、有设备被打开、或者有文件系统挂载着它。`lsmod` 第三列 `Used by` 就是这个计数和依赖列表。

> 模块里不能做用户态习惯的事：不能调用 `printf`（用 `printk`/`pr_info`）、不能用浮点（内核默认不保存 FPU 状态，开了 `kernel_fpu_begin` 才能用）、不能睡眠的上下文里不能睡眠（中断处理、自旋锁持有期间）。这三条是新手最常踩的坑。

## 字符设备驱动

以最简单的字符设备为例，核心是三个结构体：`struct file_operations`（用户态操作到内核函数的映射）、`struct cdev`（设备实例）、以及设备号 `dev_t`（主设备号 + 次设备号）。

```c
#include <linux/fs.h>
#include <linux/cdev.h>

static dev_t devno;
static struct cdev my_cdev;

static ssize_t my_read(struct file *f, char __user *buf,
                       size_t len, loff_t *off)
{
    char kbuf[] = "hello from kernel\n";
    size_t n = min(len, sizeof(kbuf) - 1);

    /* 用户指针不能直接解引用：可能是非法地址，也可能触发缺页 */
    if (copy_to_user(buf, kbuf, n))
        return -EFAULT;
    *off += n;
    return n;
}

static const struct file_operations my_fops = {
    .owner = THIS_MODULE,     /* 防止使用中被卸载 */
    .read  = my_read,
    .llseek = no_llseek,
};

static int __init my_init(void)
{
    int ret = alloc_chrdev_region(&devno, 0, 1, "mydev");
    if (ret) return ret;

    cdev_init(&my_cdev, &my_fops);
    ret = cdev_add(&my_cdev, devno, 1);
    if (ret) {
        unregister_chrdev_region(devno, 1);
        return ret;
    }
    pr_info("mydev: major=%d minor=%d\n",
            MAJOR(devno), MINOR(devno));
    return 0;
}
```

`copy_to_user` / `copy_from_user` 不是可选的：用户态传进来的指针必须经过这两者，因为它们会做地址合法性检查、处理缺页（必要时睡眠），并在失败时返回未拷贝的字节数。直接 `memcpy(buf, ...)` 在开了 `SMAP`（Supervisor Mode Access Prevention）的现代 CPU 上会直接 fault。

设备节点怎么来？内核只负责注册设备号与 `cdev`，`/dev/mydev` 这个文件是由用户态的 udev（或 mdev）根据 sysfs 里的信息创建的。所以调试时若发现 `/dev` 下没有节点，先看 `cdev_add` 是否成功，再看有没有创建 `device` 对象，最后才是 udev 规则。另一种做法是手工 `mknod /dev/mydev c <major> <minor>`，能快速验证驱动本身是否工作，排除 udev 的干扰。

## 模块参数与 sysfs

模块可以在加载时接收参数，这是调试和调优的常用手段：

```c
static int count = 1;
module_param(count, int, 0644);       /* 权限 0644 会生成 /sys/module/xxx/parameters/count */
MODULE_PARM_DESC(count, "number of items, default 1");
```

```bash
sudo insmod mymod.ko count=8
cat /sys/module/mymod/parameters/count
echo 16 | sudo tee /sys/module/mymod/parameters/count   # 有写权限就能改
```

`module_param` 的权限参数决定了 sysfs 里的文件权限。`0` 表示不创建 sysfs 文件，只能加载时传参；`0644` 则允许运行时读写。注意 `S_IRUGO | S_IWUSR` 这种宏写法在新内核里仍然可用，但权限位直接写数字更常见。

数组参数用 `module_param_array(name, type, nump, perm)`，加载时以逗号分隔传值。字符串参数要区分 `charp`（内核分配并持有指针）与 `charp_array`，前者在模块卸载时由内核释放，后者需要自己管理。这些细节在写可配置驱动时都会遇到，建议照抄内核 `Documentation/admin-guide/kernel-parameters.rst` 里的写法，不要凭记忆。

模块之间的依赖通过导出符号解决：一方用 `EXPORT_SYMBOL_GPL(name)` 导出函数或变量，另一方直接调用，`modpost` 会在编译期把未解析符号记进 `Module.symvers`，加载时由内核的符号表解析。这也是为什么导出符号要慎用——它等于把内部实现变成了对外 ABI，一旦导出就不好改了。

## 常见坑

- **`insmod` 与 `modprobe` 的区别**：前者只加载指定的 `.ko` 文件，不处理依赖；后者查 `/lib/modules/$(uname -r)/modules.dep`，自动加载依赖，还会处理 `modules.alias` 里的设备别名。
- **内核版本不匹配**：`insmod` 报 `Invalid module format` 或 `version magic ... should be`。模块必须针对当前运行的内核编译，`/lib/modules/$(uname -r)/build` 必须存在（`linux-headers` 包）。
- **`pr_info` 没输出**：`dmesg` 的日志级别受 `console_loglevel` 影响，`printk` 的消息会进环形缓冲区但未必打到控制台。用 `dmesg -w` 或看 `/proc/kmsg`（需要 root）。
- **模块退出时忘了注销**：`cdev_del`、`unregister_chrdev_region`、`device_destroy`、`class_destroy` 顺序要反着来，漏一个下次加载就会 `Device or resource busy`。
- **`.owner = THIS_MODULE` 漏写**：模块的引用计数不会因 `open` 而增加，可能在设备被使用时被 `rmmod` 卸载，导致 use-after-free。
- **`__init` 函数里调用 `msleep` 是可以的**，但在中断上下文或持有自旋锁时绝对不行，会出现 `BUG: scheduling while atomic`。

> 调试模块最有效的组合是：`dmesg -w` 实时看日志、`/proc/kallsyms` 看符号、`crash` 或 `drgn` 看 vmcore。如果内核开了 `CONFIG_KASAN`，内存越界会被当场抓到并打印调用栈，比事后猜快得多。

## 参考资料

- Linux 内核文档：`Documentation/kbuild/modules.rst`、`Documentation/admin-guide/parameters.rst`
- 《Linux 设备驱动开发》（LDD3，Jonathan Corbet 等）· 第 2 章 构造和运行模块
- Linux man-pages：`init_module(2)`、`delete_module(2)`、`copy_from_user`
- 《Linux 内核设计与实现》（Robert Love）· 第 17 章 设备与模块
