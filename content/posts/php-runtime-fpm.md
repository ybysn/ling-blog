---
title: PHP 运行时与 FPM 模型：一次请求的完整生命周期
slug: php-runtime-fpm
date: 2026-10-17
description: 从 FPM 主进程与 worker 池讲起，说清一次请求从网关转发到脚本执行、OPcache 的作用、共享内存与预加载，以及长连接和内存泄漏的坑。
category: 编程语言
tags: [PHP, FPM, 运行时]
---

两个请求落进同一个 worker，全局变量却互不相干——PHP 的每个请求都从一片空白开始。这个共享无状态的模型让水平扩展变得简单，也解释了为什么生态里缓存组件用得如此普遍。这篇从 master 与 worker 的进程结构讲起，跟随一次请求走完网关转发到脚本执行的全过程，再看 OPcache 与预加载的作用，以及长连接和内存泄漏这些坑。

## 共享无状态模型

PHP 的经典执行模型和 Java、Node 完全不同：**每个请求都从零开始**。请求进来时启动一个新的执行上下文，加载脚本、编译、执行、释放全部内存，请求结束时所有全局变量、静态变量、对象都被销毁。

这个模型的直接后果是：

- 不存在「请求之间共享内存」的问题，也不需要担心上一个请求污染下一个；
- 每次请求都要重新编译脚本，这是 OPcache 存在的原因；
- 无法像 Node 那样在内存里维护连接池或缓存（除非借助扩展或外部服务）；
- 语言层面的内存泄漏基本不影响生产，因为进程会在请求结束后回收全部内存——但扩展和 OPcache 的泄漏会累积。

> 「共享无状态」是 PHP 最重要的工程特性：它让水平扩展变得几乎无脑（多开几个进程就行），代价是无法在进程内保持状态。理解了这一点，就知道为什么 PHP 生态里 Redis 用得如此普遍。

## FPM 的进程结构

PHP-FPM 是 FastCGI 进程管理器，结构只有两层：

| 角色 | 数量 | 职责 |
|---|---|---|
| master 进程 | 1 | 读取配置、监听端口、管理 worker 生命周期、处理信号 |
| worker 进程 | 由 `pm.max_children` 决定 | 接受连接、执行脚本、返回响应 |
| （可选）慢日志与状态 | — | `request_slowlog_timeout`、`pm.status_path` |

请求路径是：Nginx 收到 HTTP 请求，对 `.php` 走 `fastcgi_pass` 转给 FPM 的监听 socket，FPM 的某个空闲 worker 接收，执行脚本，把结果（含响应头）返回给 Nginx，worker 回到空闲池。

进程管理有三种模式：

| 模式 | 行为 | 适用 |
|---|---|---|
| `static` | 固定数量 worker | 内存可控、流量稳定，性能最好 |
| `dynamic` | 按空闲数在 min/max 之间增减 | 流量波动，默认推荐 |
| `ondemand` | 完全没有请求时不驻留 worker | 极低流量、内存紧张的环境 |

`dynamic` 的关键参数是 `pm.max_children`、`pm.start_servers`、`pm.min_spare_servers`、`pm.max_spare_servers`、`pm.max_requests`。其中 `pm.max_children` 直接决定了并发能力上限：每个 worker 同时只能处理一个请求。

## 一次请求发生了什么

```php
<?php
// index.php —— 观察一次请求的执行边界
declare(strict_types=1);

// 1. 请求开始时 $_SERVER 已经被 FPM 填好
$start = microtime(true);

// 2. 脚本每次请求都会重新编译（除非 OPcache 命中）
function fib(int $n): int {
    return $n < 2 ? $n : fib($n - 1) + fib($n - 2);
}

// 3. 全局与静态变量不会跨请求保留
static $counter = 0;      // 函数内静态变量：本次请求内保持，请求结束即销毁
$counter++;

// 4. 输出缓冲
ob_start();
echo "fib(25) = ", fib(25), "\n";
echo "pid = ", getmypid(), "\n";          // 同一个 worker 处理多个请求时 pid 相同
echo "request = ", $_SERVER['REQUEST_URI'] ?? '/', "\n";
echo "counter = ", $counter, "\n";
$body = ob_get_clean();

// 5. 响应头通过 header() 设置，最终由 FPM 交给 Nginx
header('Content-Type: text/plain; charset=utf-8');
header('X-Runtime: ' . round((microtime(true) - $start) * 1000, 2) . 'ms');
echo $body;
```

把这段脚本跑起来后连续刷新几次，会看到 `pid` 相同（worker 复用）而 `counter` 始终是 1（每次请求都是新上下文）。这两个现象的对比正是理解 FPM 模型的入口。

## OPcache 与预加载

每次请求都重新编译 PHP 源码，成本可能比执行还高。OPcache 把编译后的字节码存进共享内存，请求只需从共享内存读取，跳过词法与语法分析。

| 配置 | 作用 | 常见取值 |
|---|---|---|
| `opcache.enable` | 总开关 | 生产必须开 |
| `opcache.memory_consumption` | 共享内存大小（MB） | 128 到 256 |
| `opcache.max_accelerated_files` | 可缓存文件数 | 大于项目文件数，如 20000 |
| `opcache.validate_timestamps` | 是否检查文件修改时间 | 生产设 0，配合部署时 reload |
| `opcache.revalidate_freq` | 检查间隔（秒） | `validate_timestamps=1` 时生效 |
| `opcache.preload` | 预加载脚本（PHP 7.4+） | 启动时执行一次，常驻共享内存 |

`validate_timestamps=0` 是典型的取舍：省掉了每次请求的 `stat` 系统调用，但代码更新后必须重启 FPM 才生效。因此部署流程里必须有 `systemctl reload php-fpm` 这一步，否则会出现「代码推上去了但线上还是老逻辑」的经典事故。

PHP 7.4 的预加载让部分类在启动时就编译进共享内存，后续请求直接可用。代价是预加载的代码一旦有依赖缺失，FPM 会启动失败；而且它不适用于会动态生成的文件。实际使用中要谨慎，通常只预加载框架的核心类。

## 常见坑

**`pm.max_children` 配得过大。** 每个 worker 都有内存开销（几 MB 到几十 MB，取决于扩展和脚本），配太大会在流量高峰时触发 OOM killer，表现为「FPM 突然大量 502」。经验公式是 `max_children = 可用内存 / 单 worker 峰值内存`，并用 `pm.status_path` 观察 `active processes` 和 `max children reached`。

**只调 `max_children` 不调 Nginx 的连接队列。** Nginx 的 `fastcgi` 上游队列默认会无限排队，worker 全忙时请求在队列里堆积，超时后一起返回 504。需要配合 `fastcgi_read_timeout` 和 `keepalive` 设置，并监控排队情况。

**长连接与 FPM。** PHP 的 `pconnect`（持久连接）在 FPM 下作用有限，因为 worker 之间的连接不能共享，而每个 worker 又会在请求结束时释放大部分状态。数据库连接池在 PHP 里通常通过 ProxySQL、PgBouncer 这类中间件实现，或者使用 Swoole/RoadRunner 这类常驻进程运行时。

**内存泄漏在常驻进程下才致命。** 传统的 FPM 模式下，请求结束即回收，泄漏被掩盖了。一旦改用 Swoole、ReactPHP、RoadRunner 这类常驻模型，同样的代码就会持续涨内存。迁移前必须确认代码里没有「静态数组无限追加」「循环引用」「扩展级泄漏」。

**`opcache.preload` 与 `cli` 冲突。** `preload` 只对 FPM/Apache 模块有效，命令行下不会生效，而且配置了 `preload` 后 `opcache.preload_user` 必须指定，否则 FPM 拒绝以 root 运行预加载。

**`pm.max_requests` 不设。** 这个参数让 worker 在处理 N 个请求后自我重启，是抵御内存泄漏的最后一道防线。生产环境建议设成几千，代价是少量重启开销。

## 与其他运行时模型的对比

| 模型 | 代表 | 状态保持 | 并发单位 | 典型并发上限 |
|---|---|---|---|---|
| 每请求一进程/线程 | PHP-FPM、CGI | 无 | worker 进程 | 几百 |
| 常驻事件循环 | Node.js | 有 | 单线程回调 | 上万连接 |
| 协程运行时 | Swoole、RoadRunner | 有 | 协程 | 上万 |
| 线程池 | Java Servlet | 有 | 线程 | 几百到几千 |

PHP 在这张表里的位置很特殊：它的并发上限受限于 worker 数量，但每个请求的隔离性最好，排查问题最简单（复现就是刷新一下）。这也解释了为什么 PHP 在「快速迭代的 Web 应用」上长期有生命力，而在「长连接、实时推送」场景必须换运行时。

> 判断是否需要换运行时，看两点：是否需要跨请求共享内存状态；是否需要维持大量长连接。两个都是「是」，就该考虑 Swoole 或 RoadRunner；否则 FPM 的简单性就是最大的优势。

## 工程上的配置基线

一个可用的 FPM 基线配置（`www.conf`）：

```ini
pm = dynamic
pm.max_children = 50          ; 按内存算：可用内存 / 单 worker 峰值
pm.start_servers = 10
pm.min_spare_servers = 5
pm.max_spare_servers = 20
pm.max_requests = 5000        ; 防内存泄漏的兜底
request_terminate_timeout = 30s
slowlog = /var/log/php-fpm/slow.log
request_slowlog_timeout = 5s
```

配合 Nginx 侧：

```nginx
location ~ \.php$ {
    fastcgi_pass unix:/run/php/php-fpm.sock;
    fastcgi_read_timeout 30s;
    fastcgi_buffers 16 16k;
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
}
```

两个文件里的超时值要一致，否则会出现「PHP 还在跑但 Nginx 已经断开」的浪费。`slowlog` 是排查慢请求最有效的工具，它会记录慢请求的完整调用栈，比 `strace` 好用得多。

## 参考资料

- PHP 官方手册：PHP-FPM（Installation、Configuration、`pm` 与 `opcache` 配置项）
- PHP 官方手册：OPcache（`opcache.preload`、`validate_timestamps` 说明）
- PHP 官方 RFC：Preloading（PHP 7.4）
- Nginx 官方文档：`ngx_http_fastcgi_module`（`fastcgi_pass`、`fastcgi_read_timeout`）
