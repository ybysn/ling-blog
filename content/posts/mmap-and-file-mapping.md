---
title: mmap 与内存映射文件
slug: mmap-and-file-mapping
date: 2026-10-23
description: mmap 把文件页映射进虚拟地址空间，让读写变成访存。从 VMA 与缺页异常讲清映射过程、同步语义与常见坑。
category: 操作系统
tags: [mmap, 虚拟内存, Linux]
---

mmap 返回的那一刻，内核其实没读任何磁盘数据——它只是在进程地址空间里圈出一块地方，附带记下对应的文件与偏移。真正的 IO 要等你第一次访问那个地址、页表查不到时才发生。零拷贝与随机访问从这份"延迟"里来，SIGBUS 这类坑也从这里来，映射的整个过程就沿着它展开。

## 一次映射建立的是什么

`mmap` 的签名看起来简单：

```c
void *mmap(void *addr, size_t length, int prot, int flags,
           int fd, off_t offset);
```

它做的事情是：在调用进程的虚拟地址空间里**划出一段区域**，登记到内核的 VMA（Virtual Memory Area）树上，并记下"这段区域对应的后备文件是哪个、从哪个偏移开始"。注意：**调用返回时，并没有读磁盘，也没有分配物理页**。真正的数据搬运要等到第一次访问触发缺页异常才发生。

这个"延迟"是 mmap 的全部价值所在，也是它所有坑的来源。它把"读文件"这个显式动作变成了"访问内存"这个隐式动作，好处是零拷贝、可以随机访问、可以和内存共享；代价是错误处理从返回值变成了 `SIGBUS`/`SIGSEGV`，而且延迟被摊到了每次访问上。

| 参数 | 含义 | 常见取值 |
|---|---|---|
| `prot` | 内存保护 | `PROT_READ`、`PROT_WRITE`、`PROT_EXEC` |
| `flags` | 映射类型 | `MAP_SHARED`、`MAP_PRIVATE`、`MAP_ANONYMOUS` |
| `fd` | 后备文件 | 普通文件、`/dev/zero`、memfd |
| `offset` | 文件内偏移 | 必须是页大小（4096）的整数倍 |

> 一句话记住共享与私有的区别：`MAP_SHARED` 的写入会回到文件，其他进程也看得见；`MAP_PRIVATE` 用写时复制，写入只对本进程可见，永远不会落盘。这个区别在 fork 之后变得尤其重要。

## 从 VMA 到缺页异常

`mmap` 内部走的是 `ksys_mmap_pgoff`，最终调用文件系统的 `mmap` 回调（`file_operations->mmap`），后者通常调用 `generic_file_mmap`，把 `vm_ops` 设成 `file_vm_ops`。此时 VMA 上的 `vm_file` 指向打开的 `struct file`，`vm_pgoff` 记着起始页号。

第一次读映射区里的某个地址，CPU 查页表发现 PTE 为空，触发缺页异常，路径是：

| 步骤 | 函数 | 作用 |
|---|---|---|
| 1 | `do_user_addr_fault` | 检查地址是否落在某个 VMA 内 |
| 2 | `handle_mm_fault` | 逐级建立页表项 |
| 3 | `do_fault` → `filemap_fault` | 在页缓存里找页，找不到就发起读 IO |
| 4 | `page_mkwrite`（写时） | 通知文件系统"这页要被写了" |

`filemap_fault` 会先查页缓存（address_space 的 xarray），命中就直接把页装进 PTE；未命中则 `page_cache_sync_readahead` 发起同步读，同时预读后面的若干页。这就是为什么顺序读一个 mmap 文件速度不差——预读逻辑和 `read()` 是同一套。

> 缺页是 mmap 的常规路径而不是异常路径。一个 100MB 的映射第一次遍历会触发两万多次缺页，每次都要走一遍上面的流程。这解释了为什么 mmap 的"启动延迟"往往比 `read()` 高：它把 IO 打散成了很多次小缺页。

## 共享映射的同步语义

这是实际工程里最容易出错的地方。

`MAP_SHARED` 映射同一个文件的多个进程，看到的是**同一份页缓存**，所以一个进程写、另一个进程立刻能读到，不需要 `write()` 也不需要 `fsync()`。但"立刻能读到"只保证到页缓存这一层，不保证落到磁盘。

```c
/* 典型用法：映射一个文件，写入，同步 */
int fd = open("data.bin", O_RDWR);
struct stat st;
fstat(fd, &st);

void *p = mmap(NULL, st.st_size, PROT_READ | PROT_WRITE,
               MAP_SHARED, fd, 0);
if (p == MAP_FAILED) { perror("mmap"); return 1; }

memcpy(p, "hello", 5);          /* 只改了页缓存，还没写盘 */
msync(p, 4096, MS_SYNC);        /* 把脏页刷到磁盘，MS_SYNC 会等待完成 */
munmap(p, st.st_size);
close(fd);
```

`msync` 的语义是"把这范围内的脏页回写并等待"。`MS_ASYNC` 只是把页标脏并交给回写线程，不等待。不调用 `msync` 也不会丢数据——内核的回写线程（`writeback`）会周期性地把脏页刷出去，只是时机不确定，掉电时可能丢失最近若干秒的写入。

`MAP_PRIVATE` 则完全相反：写入触发 COW，分配一个新页，页表指向新页，原来的页缓存页不动。所以私有映射的写入**永远不会**反映到文件，`msync` 对它也没有意义（它刷的只是私有副本，不会回写文件）。

## 什么时候用 mmap，什么时候用 read

| 场景 | 推荐 | 理由 |
|---|---|---|
| 顺序读大文件一次 | `read` + 大 buffer | 预读友好，错误处理简单 |
| 随机访问大文件 | `mmap` | 省掉 seek + read 的两次拷贝 |
| 多进程共享只读数据 | `mmap` + `MAP_SHARED` | 物理页共享，零拷贝 |
| 数据库索引文件 | `mmap` | 让操作系统做缓存管理 |
| 追加写日志 | `write` | 映射无法处理文件增长 |
| 需要精确控制 IO 时机 | `pread`/`pwrite` | mmap 的缺页时机不可控 |

一个被反复讨论的例子是数据库：LMDB、RocksDB 的 mmap 模式都依赖 mmap 让内核管理缓存，好处是简单、没有双缓冲；坏处是**缺页延迟不可控**，一个冷页的缺页可能带来几百微秒的延迟尖刺，这对 P99 敏感的服务是灾难。所以很多系统选择自己管理 buffer pool。

如果确定了要用映射，`madvise` 是一组值得了解的调优旋钮：`MADV_SEQUENTIAL` 让内核加大预读窗口，适合顺序扫描；`MADV_RANDOM` 关掉预读，适合随机访问；`MADV_DONTNEED` 把指定范围内的页从进程的页表里丢掉（私有映射相当于释放，共享映射只是解除映射，数据仍在页缓存里）；`MADV_HUGEPAGE` 请求使用透明大页，能显著减少 TLB 未命中，但会放大缺页延迟。这些建议不改变语义，只影响内核的决策，用错了顶多性能差，不会出错。

## 常见坑

- **文件被截断会收到 SIGBUS**：如果另一个进程 `ftruncate` 把文件改小了，再访问超出新长度的映射区，内核无法把页读进来，会发 `SIGBUS` 而不是 `SIGSEGV`。这个信号默认终止进程，且无法通过检查返回值避免——只能在信号处理里 `siglongjmp` 或干脆不用共享映射。
- **`offset` 必须是页对齐**：`mmap` 的 `offset` 不是页大小的整数倍会直接返回 `EINVAL`。想映射文件的第 100 字节开始，得从第 0 页开始映射再 `p + 100`。
- **映射长度会自动向上取整**：`length` 不是页大小的整数倍时，内核会映射到下一个页边界。所以 `mmap` 100 字节会映射 4096 字节，写超出文件长度的部分同样会 SIGBUS。
- **`munmap` 之后指针失效**：这不是"释放内存"，而是"解除映射"。之后任何访问都是 `SIGSEGV`，而且这个错误往往在很远的地方才暴露。
- **`MAP_ANONYMOUS` 也要 `fd = -1`**：虽然内核忽略 `fd`，但传 0 会被当成 stdin 的 fd，某些检查严格的实现会报错。
- **fork 后共享映射仍然共享**：`MAP_SHARED` 的映射在 `fork` 后父子进程仍指向同一物理页；`MAP_PRIVATE` 的映射则通过 COW 隔离。这一点在实现"父子进程共享环形缓冲区"时很关键。

> 排查 mmap 相关问题，`/proc/<pid>/maps` 是第一个该看的文件，它列出每个 VMA 的地址范围、权限、偏移与后备文件；`/proc/<pid>/smaps` 更进一步，给出每个 VMA 的 `Rss`、`Pss`、`Shared_Clean`、`Private_Dirty`，能直接看出哪些映射在吃内存。

## 参考资料

- Linux man-pages：`mmap(2)`、`msync(2)`、`madvise(2)`、`proc(5)` 中的 `/proc/pid/smaps`
- 《Linux/UNIX 系统编程手册》（TLPI）· 第 49 章 内存映射
- Linux 内核文档：`Documentation/filesystems/locking.rst`（`page_mkwrite` 语义）、`Documentation/admin-guide/mm/` 下的 page cache 文档
- 《Operating Systems: Three Easy Pieces》· 第 23 章 虚拟内存细节
