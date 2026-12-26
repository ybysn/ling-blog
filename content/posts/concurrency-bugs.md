---
title: 并发 Bug：竞态、原子性破坏与死锁
slug: concurrency-bugs
date: 2026-08-17
description: 并发 bug 分三类：原子性破坏、顺序破坏与死锁。用最小复现例子讲清每类 bug 的成因，给出 TSan、helgrind 等工具的实战用法与防御清单。
category: 操作系统
tags: [并发, 竞态条件, 操作系统]
---

一个依赖执行交错的错误，可能百万次运行才走一次；等你看到数据损坏的现场，肇因已在几秒前另一个线程里消失。并发 bug 难在概率性、远距离因果与复现成本，所以更要靠分类来排查，而不是靠打日志碰运气。这一篇按真实 bug 研究给出的三大类——原子性破坏、顺序破坏与死锁——各配一个最小复现例子讲清成因，再给出 TSan、helgrind、Go race detector 的实战用法与一份防御性设计清单。读完至少知道「测试跑了一周没崩」为什么不算证据。

## 并发 bug 为什么难

并发 bug 的三个特征决定了它的调试难度：

1. **概率性**：依赖执行交错，错误路径可能百万分之一才走一次，单线程测试思维完全失效。
2. **远距离因果**：出错现场（数据损坏）和肇因（几秒前另一个线程的错误写）在时间与空间上完全分离，栈回溯只给你「尸体解剖」。
3. **复现成本高**：出错一次可能要几天连续运行，改一行代码就要重新等几天，迭代极慢。

Lu 等人对 MySQL、Apache、Mozilla 的真实并发 bug 做过分类研究，结论很有指导意义：绝大多数非死锁 bug 都能归入两大类——**原子性破坏（atomicity violation）**与**顺序破坏（order violation）**；死锁则是第三大类。按这三类排查，比盲目打日志高效得多。

## 第一类：原子性破坏

**代码假设一段操作是原子的，但实际可能被穿插。**

经典例子（Linux 内核真实修过的模式）：线程 1 执行 `if (thd->proc_info) { ... strlen(thd->proc_info) ... }`，线程 2 执行 `thd->proc_info = NULL;`。线程 1 判空成功后、strlen 之前，线程 2 把指针置空——崩溃。

注意这里**不缺锁的顺序**，缺的是「判空与使用」这两步的不可分割性。单看每一步都没错，组合起来才有缝。

修法有三种，按侵入性递增：

- **扩大临界区**：把整段操作包进一把锁（最常见）；
- **让操作真正原子**：指针换 `std::atomic`，用 CAS 一次完成「读出旧值并置空」；
- **交换所有权**：让置空线程同时负责释放，读线程拿到的一定是有效快照。

```cpp
// 原子性破坏：check 与 use 之间有缝
if (node) {                  // 线程 A
    process(node->data);     // 线程 B 在此期间 delete node
}
// 修法：引用计数 / shared_ptr，让「拿到」和「用完」之间对象保证活着
std::shared_ptr<Node> n = std::atomic_load(&node);
if (n) process(n->data);     // 引用计数保证 n 存活到作用域结束
```

判断一个 bug 是不是这一类，问一句：**「这段代码以为哪几步是连在一起的？」** 找到那几步，看它们之间有没有缝。

## 第二类：顺序破坏

**代码假设 A 一定发生在 B 之前，但没有任何机制保证。**

真实案例（Mozilla）：图形线程先创建连接并设置 `mState`，另一个线程用这个连接。正确性依赖「创建先于使用」，但两者之间没有同步原语，只是「碰巧」按期望顺序执行。机器负载一变化、核数一变，顺序就翻车。

```python
# 顺序破坏：两个线程各自执行
def thread_init():
    conn = connect()
    mState = "ready"          # (2) 期望先于 (3)

def thread_worker():
    while mState != "ready":  # (1) 轮询？既忙等又没内存屏障
        time.sleep(0.01)
    conn.query(...)           # (3) 可能看到 ready 但 conn 未完全可见
```

这里的坑还有一层：`mState = "ready"` 与 `conn = connect()` 的写入顺序，另一个线程看到的顺序**不一定**是你写的顺序（编译器重排 + CPU 乱序执行 + 缓存延迟）。所以「用一个普通变量当标志」在无内存屏障的语言里本来就是未定义行为。Python 的 GIL 恰好掩护了这一层，C/C++/Java 则完全暴露。

修法是显式同步：用条件变量替换轮询（创建完成后 `signal`），或用事件/fence 建立 happens-before 关系。**本质是补上代码隐含假设的那个「先后」约束**，让编译器和硬件都知道这段顺序不许动。

## 第三类：死锁

**一组线程互相持有对方需要的锁，形成环，全体永久阻塞。**

死锁的四个必要条件（Coffman 条件）：互斥、持有并等待、不可剥夺、循环等待。破坏任意一条即可预防，工程上最实用的是**破坏「循环等待」——规定全局锁顺序**。所有代码路径都按同一顺序拿锁，环就不可能形成。

排查死锁的两个工具级手段：

```bash
# 1. 用 pstack/gdb 看线程栈，找互相等锁的环
gdb -p <pid> -batch -ex "thread apply all bt" | grep -A2 mutex_lock

# 2. JVM 自带死锁检测
jstack <pid> | grep -A 10 "Found one"
```

预防层面的实践清单：

- 一次需要多把锁时用「全有或全无」的获取原语（`std::scoped_lock(a, b)` 内部用死锁避免算法；Java 按 `System.identityHashCode` 排序加锁）；
- **锁内不做回调、不做 IO、不调用未知代码**——回调里再拿别的锁，锁序就失控了；
- 加 try-lock 超时兜底（`pthread_mutex_timedlock`），拿不到就回退重试，至少不死锁，代价是要处理部分失败；
- 能不嵌套就不嵌套：先拷贝数据出临界区再慢慢处理。

**饥饿与活锁**是死锁的近亲：饥饿指某个线程永远抢不到资源（锁不公平或一直被高优先级插队），活锁指两个线程不断检测到冲突又不断让步、永远在动却永远无进展（如随机退避没随机化的重试循环）。定位这类问题的特征是 CPU 占用正常甚至偏高，但吞吐为零。

## 找并发 bug 的实战工具

| 工具 | 机制 | 开销 | 适用 |
|---|---|---|---|
| ThreadSanitizer（TSan） | 编译插桩，追踪 happens-before | 5~15 倍慢、内存大 | C/C++/Go 单测阶段，能力最强 |
| Valgrind helgrind | 二进制翻译 + 锁集合分析 | 10~100 倍慢 | 无源码重编条件时 |
| Java jepsen / jcstress | 压力并发测试框架 | 中 | 验证并发类库 |
| Go race detector | 与 TSan 同源 | 2~10 倍慢 | `go test -race` 常开 |

```bash
# C/C++：一次编译时加两个标志
clang -fsanitize=thread -g main.c -o main && ./main
# 有竞态时输出 WARNING: ThreadSanitizer: data race，附两个冲突线程栈

# Go：测试与运行时都可用
go test -race ./...
go run -race main.go
```

TSan 报告的是「两次访问之间没有 happens-before 边且至少一次写」，这正是数据竞争的形式化定义。要注意**数据竞争（data race）与竞态条件（race condition）概念不同**：前者是内存模型层面的未定义行为，TSan 能查；后者是逻辑层面的错误结果，没有数据竞争也可能发生（比如全用锁保护但逻辑顺序错了——顺序破坏那一类）。所以 TSan 干净不等于并发正确。

压测技巧：**让交错更容易暴露**。多线程压测时同步缩小堆、降低 CPU 数（`taskset -c 0`）、调小 sleep、用 `rr record --chaos` 这类混沌调度，把概率放大几个量级。在 16 核机器上复现不了的 bug，绑单核跑一晚经常就出来了。

## 防御性设计清单

写多线程代码时的自查项，按优先级：

1. **能不能不上共享**。线程本地变量、消息传递（队列/channel）、不可变数据结构，任何一种都直接消灭一类 bug。Go 的哲学「不要通过共享内存来通信」就是这条。
2. **共享了就要有明确的锁所有权文档**。哪个锁保护哪些字段，写在数据结构定义旁边。没有文档的锁约定必然被后人破坏。
3. **锁序写成全局规则并让所有人可查**。code review 时对照检查，工具（如 Clang 的 `-Wthread-safety`，配 `GUARDED_BY` 注解）可以把约定变成编译期检查。
4. **临界区最小化**：只碰数据，不做 IO、不调回调、不调可重入自身的函数。
5. **上线前过一遍 TSan/race detector**，并保留在 CI 里（哪怕只跑一部分用例）。
6. **对等待关系用条件变量/channel，不用轮询标志位**。轮询既烧 CPU 又没有内存屏障保证。

## 常见坑

- **以为加锁就万事大吉**：锁解决原子性，不解决顺序。初始化依赖、发布顺序这类问题要靠显式的同步点（条件变量、barrier、原子 release/acquire）。
- **忘了锁的可重入性差异**：pthread mutex 默认不可重入，持有时再 lock 直接死锁；同一线程递归调用要 `PTHREAD_MUTEX_RECURSIVE` 或重构消除递归。「可重入锁」是补丁不是设计，通常说明临界区职责没拆干净。
- **double-checked locking 裸写必错**：C++11 之前的经典错误，指针赋值与对象构造可重排。用局部 static、`call_once`、原子 + acquire 语义，别手写。
- **在信号处理函数里调非异步信号安全函数**：信号处理函数可能在任意线程任意指令间插入，拿锁的函数直接死锁。信号处理只做「置标志 + 写 pipe」，其余回主循环处理。
- **误把「测试跑了一周没崩」当正确性证据**：并发 bug 的不出错概率可以任意接近 1，只有证明（工具、模型检查、形式化 reasoning）才算数。

## 参考资料

- Operating Systems: Three Easy Pieces（OSTEP）· 第 32 章（Common Concurrency Problems）、第 33 章（Event-based Concurrency）
- Lu et al.：Learning from Mistakes — A Comprehensive Study on Real World Concurrency Bug Characteristics（ASPLOS 2008）
- 《深入理解计算机系统》（CSAPP）第 12 章 并发编程
- ThreadSanitizerWiki：github.com/google/sanitizers（TSan 算法与使用）
