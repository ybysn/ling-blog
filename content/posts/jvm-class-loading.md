---
title: JVM 类加载与字节码：从 .class 到可执行方法
slug: jvm-class-loading
date: 2026-10-22
description: 讲清类加载的五个阶段、双亲委派与打破它的场景、类初始化时机，以及字节码结构和 JIT 如何决定热点方法的性能。
category: 编程语言
tags: [JVM, 类加载, 字节码]
---

一个静态代码块什么时候执行，往往比想象中更难预判：它在类被真正用到之前就已经跑过了，而「真正用到」的判定规则有好几条。从读入字节流到类初始化，中间经过验证、准备、解析几步，每步都有各自的坑；双亲委派既是安全边界，也留下了不少被有意打破的场合。再往下走到字节码结构与 JIT 编译，同一个方法的性能差别也能找到源头。

## 类加载的五个阶段

类从 `.class` 文件到能执行，要经过**加载（Loading）、验证（Verification）、准备（Preparation）、解析（Resolution）、初始化（Initialization）**五个阶段，其中验证、准备、解析合称「连接（Linking）」。

| 阶段 | 做什么 | 关键点 |
|---|---|---|
| 加载 | 读字节流，生成 `Class` 对象与 `Klass` 元数据 | 不要求来源是文件，可以从网络、数据库、动态代理生成 |
| 验证 | 检查字节码合法性 | 魔数、版本号、符号引用、栈映射帧、字节码逻辑 |
| 准备 | 给静态变量分配内存并设零值 | `static int a = 1` 此时 `a` 是 0，赋 1 发生在初始化 |
| 解析 | 把符号引用换成直接引用 | 符号引用是字符串描述，直接引用是指针或偏移量 |
| 初始化 | 执行 `<clinit>` | 收集静态赋值语句与 `static {}` 块，按源码顺序执行 |

解析阶段可以在初始化之后再发生，这是 JVM 的「懒解析」优化：只有真正用到某个方法或字段时才解析，减少启动开销。

「准备阶段设零值」是个高频考点：`static final int A = 100` 因为是常量，在准备阶段就被直接赋值为 100（属于编译期常量，放在常量池）；而 `static int B = 100` 要等到初始化阶段才执行赋值。

## 类初始化的时机

只有**主动引用**才会触发初始化，六种情况：

1. `new`、读写静态字段（非 final 编译期常量）、调用静态方法；
2. 反射调用 `Class.forName`（注意它默认会初始化，而 `ClassLoader.loadClass` 不会）；
3. 初始化子类时先初始化父类；
4. 作为程序入口的主类；
5. 使用 `MethodHandle` 解析到静态方法；
6. JDK 8 起，接口里定义的默认方法被实现类调用时。

「被动引用」不触发初始化，例如通过子类访问父类的静态字段（只初始化父类）、定义数组 `new MyClass[10]`、访问 `static final` 编译期常量。这些区别在排查「静态块什么时候执行」时很关键。

```java
public class InitOrder {
    static { System.out.println("static block"); }          // 初始化时执行
    static final int CONST = 42;                            // 编译期常量，不触发初始化

    public static void main(String[] args) throws Exception {
        Class<?> c = Class.forName("InitOrder", false, InitOrder.class.getClassLoader());
        System.out.println("forName(false) 不会初始化: " + c.getName());

        Class.forName("InitOrder");                          // 这一步才真正触发 <clinit>
        System.out.println("CONST = " + CONST);
    }
}
```

## 双亲委派与其被打破的地方

类加载器的层次是 Bootstrap（C++ 实现，加载 `java.lang.*`）→ Platform/Ext → Application（`-classpath`）。**双亲委派**指一个类加载请求先交给父加载器，父加载器找不到才自己加载。

它解决两件事：避免重复加载；保证核心类不被替换——你自己写一个 `java.lang.String` 不会被加载，因为 Bootstrap 已经加载了。

但双亲委派在三个场景下必须被打破：

| 场景 | 打破方式 | 为什么需要 |
|---|---|---|
| SPI（JDBC、JNDI） | 线程上下文类加载器 | 核心类（`DriverManager`）由 Bootstrap 加载，却要加载厂商实现 |
| Web 容器 | 每个应用一个 `WebappClassLoader`，优先自己加载 | 不同应用可以用不同版本的库 |
| 热部署 / OSGi | 自定义加载器，丢弃后重建 | 需要卸载类（类卸载要求加载器、Class 对象、实例全部不可达） |

```java
import java.sql.*;

public class SpiDemo {
    public static void main(String[] args) throws SQLException {
        // DriverManager 位于 java.sql（Bootstrap 加载），
        // 它要加载的驱动实现却来自 classpath，只能借助线程上下文类加载器
        ClassLoader cl = Thread.currentThread().getContextClassLoader();
        System.out.println("TCCL = " + cl);

        try (Connection conn = DriverManager.getConnection("jdbc:h2:mem:test")) {
            System.out.println("driver loaded: " + conn.getMetaData().getDriverName());
        }
    }
}
```

> 双亲委派不是语言规范，而是 `ClassLoader.loadClass` 默认实现里的约定。它被打破是正常的工程需求，但每一次打破都意味着「同一个类在不同加载器下是不同的类型」，跨加载器传递对象会得到 `ClassCastException: X cannot be cast to X`。

## 字节码结构

`.class` 文件是严格的二进制结构，没有压缩：

```
ClassFile {
    u4 magic;              // 0xCAFEBABE
    u2 minor_version, major_version;   // 52 = Java 8，61 = Java 17，65 = Java 21
    u2 constant_pool_count; cp_info constant_pool[];
    u2 access_flags, this_class, super_class;
    u2 interfaces_count; u2 interfaces[];
    u2 fields_count; field_info fields[];
    u2 methods_count; method_info methods[];
    u2 attributes_count; attribute_info attributes[];
}
```

看字节码最实用的命令是 `javap -c -p`。下面这个例子能同时说明「自动装箱」「字符串拼接」「`++i` 与 `i++` 的区别」：

```java
public class BytecodeDemo {
    public static int add(int a, int b) { return a + b; }
    public static String concat(String s, int n) { return s + n; }
}
```

```bash
javac BytecodeDemo.java && javap -c -p BytecodeDemo
# add 的字节码只有三条：
#   iload_0
#   iload_1
#   iadd
#   ireturn
# concat 会调用 invokedynamic makeConcatWithConstants（JDK 9+ 的字符串拼接实现）
```

`invokedynamic` 是 JDK 7 引入的第五种调用指令。JDK 9 起 `javac` 把 `+` 拼字符串从 `StringBuilder` 链改成了 `invokedynamic` + `StringConcatFactory`，好处是运行时能选择最优拼接策略，也让 `StringBuilder` 的中间对象在 JIT 里更容易消除。

## 解释执行与 JIT

字节码本身不慢，慢的是「解释」。JVM 的执行模型是混合的：

- 解释器逐条执行字节码，启动快，适合只跑一次的代码；
- JIT（C1/C2）把热点方法编译成机器码，执行快但编译有成本；
- 分层编译（Tiered Compilation，JDK 8 起默认开启）先用 C1 快速编译、收集性能数据，热点再交给 C2 深度优化。

判定「热点」的依据是方法调用计数器和回边计数器，阈值由 `-XX:TieredStopAtLevel`、`-XX:CompileThreshold` 一类参数控制。C2 的优化里最值得注意的是**去优化（deoptimization）**：基于「这个接口只有两个实现类」做的内联，如果新加载了一个实现类，已编译的代码必须退回解释执行，这就是「单态/多态内联」与类加载的耦合点。

## 常见坑

**静态块里抛异常导致 `ExceptionInInitializerError`。** 一旦 `<clinit>` 抛异常，类被标记为初始化失败，之后所有访问都会得到 `NoClassDefFoundError`，而且**不会再重试**。定位时要看 `Caused by` 里的原始异常。

**`Class.forName` 与 `loadClass` 混用。** 前者默认初始化类，后者不会。JDBC 驱动注册、静态资源初始化这类逻辑挂错位置就会出现「本地正常、容器里失效」。

**自定义加载器没处理 `getResource`。** 只重写 `findClass` 不重写资源查找，`getResourceAsStream` 会返回 null。SPI、Spring Boot 的 `LaunchedURLClassLoader` 都要专门处理。

**用 `ClassLoader.getSystemClassLoader()` 去找所有类。** 它只覆盖应用类加载器能看见的路径，Bootstrap 加载的核心类得用 `Object.class.getClassLoader()`（返回 null）或 `ClassLoader.getSystemClassLoader().getParent()`。

**`Metaspace` 溢出。** JDK 8 起永久代被 Metaspace 取代，动态生成大量类（CGLIB 代理、Groovy、大量 lambda）会导致 `OutOfMemoryError: Metaspace`。`-XX:MaxMetaspaceSize` 要留出余量，并排查是否有加载器泄漏导致类无法卸载。

**字节码版本号不匹配。** 用 JDK 17 编译出的 class（major 61）放到 JDK 8 上跑，会直接报 `UnsupportedClassVersionError`。多 JDK 环境下要用 `--release` 而不是 `-source`/`-target`，前者会同时约束 API 和字节码版本。

## 工程上的取舍

理解类加载的实际收益，通常不在「能读懂 `ClassFile` 结构」，而在三件事上：定位 `NoClassDefFoundError` 与 `ClassCastException` 的加载器问题；判断静态初始化顺序带来的副作用；以及知道 JIT 的热点阈值和去优化机制，从而避免「代码写得越抽象、运行越慢」的隐式代价。

> 一个实用的排查顺序：先看异常里的 `Caused by`，再看是哪个加载器加载的类（`-verbose:class`），最后才去怀疑字节码。类加载问题的绝大多数根因是「同一个类被加载了两次」或「初始化顺序」。

## 参考资料

- Oracle/OpenJDK 官方文档：The Java Virtual Machine Specification（Chapter 5 Loading, Linking, and Initializing）
- JVMS Chapter 4：The class File Format
- 《深入理解 Java 虚拟机》（周志明）：类加载机制、字节码执行引擎、JIT
- JEP 280：Indify String Concatenation
