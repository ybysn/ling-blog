---
title: Rust 所有权、借用与生命周期：编译期完成的内存管理
slug: rust-ownership-borrow
date: 2026-10-27
description: 从栈与堆的区别讲起，说清 Rust 所有权移动、借用规则与生命周期标注，以及这些约束在工程上带来的取舍与常见踩坑。
category: 编程语言
tags: [Rust, 所有权, 内存管理]
seeAlso: [rust-async-future, cpp-move-and-raii, go-memory-allocator, jvm-memory-and-gc]
aliases: [所有权, 借用检查, 生命周期]
---

C 里忘一次 free 就泄漏、多写一次就重复释放；Java 靠 GC 兜底，换来的却是运行时开销与不可预测的停顿。Rust 选了第三条路，在编译期用几条类型规则决定谁负责释放。这篇从栈与堆的分工讲起，说清所有权的三条规则、移动与 Copy 和 clone 的差别、借用检查器在拦什么、生命周期标注描述的是关系而不是寿命，以及这些约束在工程上的取舍与常见踩坑。

## 所有权要解决的问题

C 把内存管理完全交给程序员，忘掉一次 `free` 就是泄漏，多写一次就是 double free；Java 把这件事交给垃圾回收器，代价是运行时开销、内存峰值不可控、以及 GC 停顿。Rust 选的是第三条路：**在编译期用一套类型规则决定谁负责释放内存**，运行时不做任何追踪。

这套规则只有三条，但推导出来的约束几乎决定了 Rust 的写法：

- 每个值在任意时刻有且只有一个**所有者**（owner）；
- 所有者离开作用域时，值被自动 `drop`；
- 赋值、传参、返回会把所有权**移动**给新的所有者，旧变量随即失效。

理解这些规则之前，先记住 Rust 里「变量」和「数据」是两层东西。变量本身放在栈上（一个指针、长度、容量），真正的字节放在堆上。移动只拷贝栈上那三个机器字，堆上的数据一动不动，所以它是常数时间操作，这也是 Rust 敢于在赋值时「转移所有权」的原因。

> 所有权不是内存安全的唯一手段，而是把「谁释放这块内存」从运行时问题降级成了编译期问题。代价是程序员必须显式表达数据流向。

## 移动、复制与克隆

Rust 没有隐式的深拷贝。赋值语义由类型是否实现 `Copy` 决定：

| 类型特征 | 赋值语义 | 旧变量是否可用 | 例子 |
|---|---|---|---|
| 实现了 `Copy`（栈上定长数据） | 按位复制 | 可用 | `i32`、`bool`、`char`、`&T`、`[T; N]` |
| 未实现 `Copy`（持有堆资源） | 移动 move | 不可用 | `String`、`Vec<T>`、`Box<T>`、`File` |
| 显式调用 `.clone()` | 深拷贝 | 可用（两边独立） | 任何实现了 `Clone` 的类型 |

```rust
fn main() {
    // Copy：赋值只是复制栈上的 4 个字节
    let a: i32 = 42;
    let b = a;
    println!("a={} b={}", a, b); // 都可用

    // Move：String 的堆缓冲区只转移，不复制
    let s1 = String::from("hello");
    let s2 = s1;
    // println!("{}", s1); // 编译错误：value borrowed here after move
    println!("{}", s2);

    // 函数传参同样是移动
    let s3 = String::from("world");
    take(s3);
    // println!("{}", s3); // 编译错误：s3 已被移走

    // 想要两处都能用，只能显式克隆
    let s4 = String::from("clone me");
    let s5 = s4.clone();
    println!("{} {}", s4, s5);
}

fn take(s: String) {
    println!("{}", s);
} // s 在这里被 drop
```

`Copy` 类型和 `Clone` 类型的关键差别在于：`Copy` 是「按位复制后原变量仍然有效」，语义上不允许它同时实现 `Drop`。所以 `String` 永远不是 `Copy`——如果它是，两个变量会持有同一个堆指针，析构两次就是 use-after-free。

## 借用与借用检查器

大多数时候我们并不想交出所有权，只想临时用一下。这就是**借用**（borrowing），用 `&`（共享借用）和 `&mut`（可变借用）表达。借用检查器的规则只有两条，但非常严格：

- 同一作用域内，要么存在**任意多个** `&T`，要么存在**一个** `&mut T`，两者不能同时存在；
- 借用必须比所有者活得短。

第二条其实就是「共享不可变、可变不共享」，它是 Rust 无数据竞争保证的根基——如果一处代码正在读一个 `&Vec`，编译器会阻止任何代码在它存活期间往这个 `Vec` 里 `push`。

```rust
fn main() {
    let mut v = vec![1, 2, 3];

    let first = &v[0];          // 共享借用开始
    // v.push(4);               // 编译错误：cannot borrow `v` as mutable
                                // because it is also borrowed as immutable
    println!("{}", first);      // 最后一次使用 first，借用在此结束（NLL）

    v.push(4);                  // 现在可以了
    println!("{:?}", v);
}
```

注意上面注释里提到的 **NLL（Non-Lexical Lifetimes，Rust 2018 起默认启用）**。在更早的版本里，借用的生命周期由词法作用域决定，`first` 即使后面不再使用，也一直活到块尾，`v.push(4)` 照样报错。NLL 把借用的存活范围收缩到「最后一次使用」，这让很多原本需要额外块作用域才能写的代码自然通过。这是版本差异里最容易被老资料误导的一点：很多博客上的报错例子在新版编译器上已经不报了。

## 生命周期标注：描述关系，不是延长寿命

生命周期参数 `'a` 经常被误解成「让变量活得更久」。它什么都不延长，只是**告诉编译器几个引用之间存活范围的约束关系**，好让借用检查器有依据。

```rust
// 返回值的存活范围取决于两个入参里较短的那个
fn longest<'a>(x: &'a str, y: &'a str) -> &'a str {
    if x.len() > y.len() { x } else { y }
}

fn main() {
    let s1 = String::from("abcd");
    let result;
    {
        let s2 = String::from("xy");
        result = longest(&s1, &s2);
        println!("{}", result); // 合法：result 在这里就被用掉了
    }
    // println!("{}", result);  // 编译错误：s2 已 drop，result 可能指向它
}
```

三条工程上的实用规则，比背标注语法更有用：

1. 输入只有一个引用时，输出直接沿用它的生命周期，不需要标；
2. 方法接收 `&self` 时，输出沿用 `self` 的生命周期；
3. 其他情况必须手写标注，或者干脆返回所有权（`String` 而不是 `&str`）。

## 工程取舍

| 维度 | C / C++ | Java / Go | Rust |
|---|---|---|---|
| 释放时机 | 手动或 RAII，容易出错 | 垃圾回收或逃逸分析，运行时决定 | 编译期确定，作用域结束即释放 |
| 运行时开销 | 无 | GC 停顿、内存占用偏高 | 无（单所有权路径零成本） |
| 共享可变状态 | 靠人守规矩 | 锁 + 人守规矩 | 编译期禁止，需要 `unsafe` 或内部可变性 |
| 学习曲线 | 中等 | 低 | 高，尤其生命周期与异步组合 |

代价要说清楚。所有权模型会让一些在 Java 里写起来很顺的结构变得别扭：双向链表、图、观察者模式、跨线程共享缓存。Rust 的应对是提供 `Rc<T>`、`Arc<T>`、`RefCell<T>`、`Mutex<T>` 这类**把检查搬到运行时**的容器，用引用计数和运行期借用检查换取灵活性——这时你就从「编译期零开销」退回了「运行时开销 + panic 风险」。工程上正确的做法是先用所有权和借用解决问题，实在解不了才引入 `Rc<RefCell<T>>`，因为它会传染，且循环引用会泄漏（需要 `Weak` 打断）。

另一个取舍是**编译时间与错误信息**。泛型和生命周期让代码抽象度上升，也让编译变慢；借用检查器的报错常常指向真正的调用链而不是出错的表达式，初学时要花时间适应读错误信息。

> 判断该用哪种表达：能用 `&T` 就不用 `&mut T`，能用 `&mut T` 就不用 `Rc<RefCell<T>>`，能用 `Rc` 就不用 `unsafe`。每往右一步，安全性由编译器保证的部分就少一点。

## 常见坑

**一边遍历一边修改。** `for x in &v` 持有共享借用，循环体里 `v.push(...)` 会直接编译失败。解法是收集索引后再改、用 `retain`/`drain` 这类一次性接口，或者把要修改的部分 `std::mem::take` 出来。

**结构体里存引用。** `struct Parser<'a> { input: &'a str }` 必须带生命周期参数，而且整个结构体的存活范围被限制在 `input` 之内，很容易在跨函数传递时爆炸。多数项目干脆让结构体持有 `String`，用一点拷贝换掉传播出去的生命周期参数。

**闭包捕获方式不对。** `move` 闭包会把捕获变量整体移入，导致外部再用不了；而 `Fn` / `FnMut` / `FnOnce` 三个 trait 的区别，正是「闭包对捕获变量的使用强度」。异步代码里这个问题更突出：`async` 块默认按引用捕获，跨 `await` 持有一个 `&mut` 会让 future 变成不可 `Send`，多线程运行时上直接编译报错。

**返回局部变量的引用。** 编译器一定会拦住，但错误信息里出现 `does not live long enough` 时，真实原因往往是「函数设计上应该返回所有权」。改签名而不是硬凑生命周期，通常更快解决问题。

**误以为 `unsafe` 能绕过借用检查。** 原始指针确实可以绕过，但 `unsafe` 要求程序员自己承担全部不变量；把它当作编译器让步按钮，等于把 Rust 的内存安全退回到 C 的水平。

## 参考资料

- The Rust Programming Language（第 4 章 Understanding Ownership、第 10 章 Generic Types, Traits, and Lifetimes）
- The Rust Reference：Ownership、Borrowing、Lifetime elision
- Rust RFC 2094：Non-Lexical Lifetimes（NLL）
- Rustonomicon：Unsafe Rust、Subtyping and Variance
