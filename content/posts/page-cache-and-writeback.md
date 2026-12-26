---
title: 页缓存与脏页回写
slug: page-cache-and-writeback
date: 2026-10-19
description: 为什么 write 返回了数据却没落盘。从页缓存查找路径讲起，再讲脏页阈值、回写线程与 fsync 语义。
category: 操作系统
tags: [页缓存, 文件系统, 内核]
---

write() 返回成功，数据其实还在内存里躺着，磁盘上一个字节都没动。这个「写成功」与「已落盘」之间的落差，正是所有数据库都要认真讨论 fsync 的原因。这篇顺着写路径看页缓存怎么被索引、页何时被标脏，讲清两档脏页阈值如何分别触发异步回写与同步节流，以及 fsync 到底承诺了什么、预读又如何带来读放大。

## write 返回之后数据在哪

调用 `write(fd, buf, 4096)` 成功返回，数据**并没有**到磁盘。它只到了内核的**页缓存**（page cache）里，对应的页被标记为"脏"（dirty）。磁盘写入由内核的回写机制在之后的某个时刻异步完成。

这个设计的收益很大：进程写文件的速度取决于内存带宽而不是磁盘，多次小写入可以合并成一次大 IO，读的时候也能从缓存直接命中。代价是"写成功"和"数据持久"不再是一回事——这是几乎所有数据库都要讨论 `fsync` 的原因。

| 概念 | 含义 | 查看方式 |
|---|---|---|
| 页缓存 | 文件内容在内存中的副本 | `/proc/meminfo` 的 `Cached` |
| 脏页 | 已被修改、尚未回写的页 | `Dirty`、`Writeback` |
| 回写 | 把脏页写到块设备 | `pdflush` 时代 → 现在的 `kworker` |
| `fsync` | 强制把某文件的脏页与元数据刷盘 | 系统调用 |

## address_space：页缓存的索引结构

每个打开的文件（更准确地说是每个 inode）有一个 `struct address_space`，它的 `i_pages` 字段是一棵 **xarray**（早期是 radix tree），键是文件内的**页索引**（`offset >> PAGE_SHIFT`），值是 `struct page`。这个映射就是页缓存的全部：查缓存 = 在 xarray 里查一个键。

```c
/* 读路径的简化：先查页缓存，未命中才发起 IO */
struct page *page = pagecache_get_page(mapping, index,
                                       FGP_LOCK | FGP_CREAT, GFP_KERNEL);
if (!PageUptodate(page))
    filemap_read_folio(mapping, page);   /* 发起磁盘读 */

/* 写路径的简化：只改页内容，然后标脏 */
copy_from_user(page_address(page) + offset, buf, len);
set_page_dirty(page);                    /* 只标脏，不写盘 */
```

注意 `set_page_dirty` 只是把页加入 inode 的脏页链表并把 inode 挂到回写队列。真正的写盘由 `balance_dirty_pages` 或回写线程触发。新版本内核里 `struct page` 正在被 `struct folio` 取代，但语义不变。

> 页缓存和 buffer cache 曾经是两个东西：前者缓存文件内容，后者缓存块设备上的块。现在它们统一了——页缓存通过 `buffer_head` 或 `iomap` 直接管理块映射，`/proc/meminfo` 里的 `Buffers` 只是块设备元数据的缓存，`Cached` 才是文件页缓存。

## 脏页阈值：什么时候开始回写

内核用几个阈值控制脏页规模，都可以通过 `/proc/sys/vm/` 调整：

| 参数 | 默认量级 | 含义 |
|---|---|---|
| `dirty_ratio` | 20% | 脏页占可用内存的比例上限 |
| `dirty_background_ratio` | 10% | 后台回写线程开始工作的阈值 |
| `dirty_bytes` / `dirty_background_bytes` | 0（禁用） | 用字节数替代比例 |
| `dirty_expire_centisecs` | 3000（30 秒） | 脏页超过这个时间必须回写 |
| `dirty_writeback_centisecs` | 500（5 秒） | 回写线程的唤醒周期 |

两个阈值的作用不同：`dirty_background_ratio` 是**异步**回写的起点，超过它，后台线程开始慢慢刷，写进程不受影响；`dirty_ratio` 是**同步**节流的起点，超过它，写进程会被 `balance_dirty_pages` 强制睡眠等待回写。这个"软限 + 硬限"的设计避免了写进程把内存吃光。

```bash
# 看当前脏页情况
grep -E 'Dirty|Writeback' /proc/meminfo
# 看某块设备上的回写统计
cat /sys/kernel/debug/bdi/8:0/stats 2>/dev/null | head
# 手动触发回写（调试用，生产慎用）
sync
# 只刷某个文件（需要内核 5.x 之后，或用 syncfs 刷整个文件系统）
sync -f /path/to/file
```

## fsync 的真实语义

`fsync(fd)` 承诺：**调用返回后，该文件的全部数据与元数据都已持久化到存储介质**。这比"写到页缓存"强得多，但代价是一次磁盘往返，机械盘上几毫秒，SSD 上几十到几百微秒。

有几点经常被误解：

- `fsync` 保证的是**这个文件**，不是整个文件系统。要刷整个文件系统用 `syncfs(fd)`。
- `fdatasync(fd)` 只保证**数据**和必要的元数据（比如文件大小），不刷 `mtime` 这类可重建的元数据，比 `fsync` 快一点。
- `O_SYNC` 打开的 fd 每次 `write` 都等价于 `write` + `fsync`，慢得离谱，除非有特殊需求。
- 目录项也要刷：新建文件后要 `fsync(dir_fd)` 才能保证目录项落盘，否则崩溃后文件可能"消失"。这是很多崩溃一致性 bug 的来源。
- 写了文件又 `rename` 覆盖旧文件时，正确顺序是：写新文件 → `fsync` 新文件 → `rename` → `fsync` 目录。这是 POSIX 下保证原子替换的标准做法。

> 数据库为什么不用 `fsync` 而是用 `O_DIRECT` 或自己写日志？因为 `fsync` 的延迟受页缓存里所有脏页影响，一次 `fsync` 可能要把不相关的脏页一起刷掉。InnoDB 的做法是自己管理 buffer pool，用 redo log 保证崩溃恢复，只在检查点做一次真正的刷盘。

## 常见坑

- **`write` 成功不等于数据安全**：机器断电时，页缓存里的脏页全部丢失。需要持久化就 `fsync`，并且别忘了刷目录。
- **`fsync` 在 NFS 上语义不同**：NFS 的 `fsync` 依赖服务器实现，有时并不能真正保证持久，需要 `O_SYNC` 或者应用层校验。
- **脏页太多导致"突然卡死"**：`dirty_ratio` 是全局阈值，一个写进程把脏页堆到阈值后，所有写进程都被节流。高吞吐写场景应该用 `dirty_bytes` 并调低，把回写压力摊平。
- **`/proc/meminfo` 的 `Cached` 包含 tmpfs**：tmpfs 的页也算页缓存，但不属于任何文件系统回写，别把它当磁盘缓存。
- **`drop_caches` 是危险操作**：`echo 3 > /proc/sys/vm/drop_caches` 会清掉所有缓存，让系统短时间性能暴跌，只用于测试。
- **回写线程名字在变**：老内核是 `pdflush`，2.6.32 之后是 `bdi-default` 和 `flush-*`，现在多是 `kworker/u*`。看 `ps aux | grep flush` 找不到不代表没在回写。
- **`sync()` 返回不代表已落盘**：`sync(2)` 只是发起回写，不等待完成；`syncfs()` 也是。真正需要"等它落盘"只能用 `fsync` 或 `sync -f`（后者会等）。
- **机械盘上 `fsync` 的延迟不可预测**：一次 `fsync` 可能触发磁盘缓存刷写，延迟从几毫秒到几百毫秒都有可能。数据库的提交延迟曲线里那些尖刺，多半来自这里。

> 想观察页缓存命中率，`cachestat`（bcc 工具）能给出每秒的命中/未命中次数，比看 `free` 的输出精确得多。如果 `free` 显示可用内存很少但 `Cached` 很大，那其实是好事——内核在拿空闲内存当缓存，需要时会自动回收。

## 预读与读放大

页缓存不只缓存已经读过的页，还会**预读**（readahead）还没被请求的页。`filemap_fault` 在发现顺序访问时会按 `ra_pages` 窗口提交后续页的读 IO，窗口大小由 `/sys/block/<dev>/queue/read_ahead_kb` 决定（常见默认 128KB）。顺序读大文件时预读能把磁盘吞吐拉满；随机读时预读就是在浪费带宽，这时应该用 `posix_fadvise(fd, 0, 0, POSIX_FADV_RANDOM)` 显式关掉。

另一个容易被忽略的现象是**读放大**：一个 4KB 的随机读在机械盘上会触发一次整块 IO（最小单位往往大于 4KB），在 SSD 上也会造成不必要的读放大。数据库之所以强调"按页对齐、按页访问"，就是让文件系统的页缓存和存储的最小 IO 单位对齐，避免一次逻辑读变成多次物理读。

## 参考资料

- Linux 内核文档：`Documentation/admin-guide/sysctl/vm.rst`（脏页参数的权威说明）
- Linux man-pages：`fsync(2)`、`sync(2)`、`open(2)`（`O_DIRECT`/`O_SYNC`）
- 《Linux 内核设计与实现》（Robert Love）· 第 16 章 页高速缓存与页回写
- 《深入理解 Linux 内核》（Bovet & Cesati）相关章节，或 kernel 源码 `mm/page-writeback.c`

