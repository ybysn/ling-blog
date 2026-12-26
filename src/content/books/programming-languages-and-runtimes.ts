import type { Book } from '@/lib/books';

/** 《编程语言与运行时》：以共有抽象比较不同语言及其实现。 */
export const programmingLanguagesAndRuntimesBook: Book = {
  slug: 'programming-languages-and-runtimes',
  title: '编程语言与运行时',
  subtitle: '对象、所有权、并发与执行引擎：语言抽象如何实现',
  category: '编程语言',
  audience:
    '适合已经使用至少一门高级语言完成过项目、希望比较不同语言机制的读者。每部分先建立可迁移的抽象，再用具体语言说明实现；不要求预先掌握全部示例语言。并发与运行时章节建议结合源代码、规范和小型实验阅读。',
  preface: [
    '编程语言不仅提供不同的书写形式，也对值的所有权、对象的组织、计算执行的顺序和资源释放作出不同承诺。运行时则通过加载、内存分配、调度和即时编译等机制兑现这些承诺。理解两层之间的关系，才能把语言选择建立在约束和代价之上。',
    '本书围绕对象与资源、执行与并发、运行时实现三个主题组织。Java、Python、Go、Rust、C++、JavaScript 和其他语言作为具体实例出现，而不是被压缩成简单的优劣排序；同一语言在不同版本和实现中也可能采用不同策略。',
    '讨论语义时以语言规范和标准库文档为依据，讨论性能时则必须限定实现、版本、编译选项和工作负载。字节码、线程、协程与状态机不是同一层次的概念，垃圾回收、引用计数和所有权也不能只用“有没有 GC”概括。',
  ],
  references: [
    { title: 'Programming Language Pragmatics, 4th ed.', author: 'Michael L. Scott', note: '语言设计、语义、运行时与并发的系统性教材' },
    { title: 'Types and Programming Languages', author: 'Benjamin C. Pierce', note: '类型系统与形式语义的进一步阅读' },
    { title: 'The Rust Programming Language 与 The Rust Reference', author: 'Rust 项目', note: '所有权、借用、生命周期与异步语义' },
    { title: 'The Go Programming Language Specification 与 Go 运行时资料', author: 'Go 项目', note: 'Go 的语言语义、内存模型和运行时实现' },
    { title: 'Java Virtual Machine Specification、ECMAScript 与 CPython 文档', author: 'Oracle / Ecma International / Python 软件基金会', note: '虚拟机、语言语义和解释器的规范来源' },
  ],
  parts: [
    {
      title: '第一部分 对象与资源',
      subtitle: '值、对象图、所有权与资源生命周期',
      chapters: [
        { slug: 'js-closure-and-prototype', title: 'JavaScript 的闭包与原型链' },
        { slug: 'java-collections-stream', title: 'Java 集合与 Stream：容器和惰性管道' },
        { slug: 'cpp-move-and-raii', title: 'C++ 移动语义与 RAII' },
        { slug: 'rust-ownership-borrow', title: 'Rust 所有权、借用与生命周期' },
      ],
    },
    {
      title: '第二部分 执行与并发',
      subtitle: '调用、状态机、调度与同步原语',
      chapters: [
        { slug: 'python-asyncio', title: 'Python asyncio：协程与事件循环' },
        { slug: 'python-gil', title: 'Python 的全局解释器锁与并行边界' },
        { slug: 'go-concurrency', title: 'Go 并发模型：Goroutine 与 Channel' },
        { slug: 'go-scheduler-gmp', title: 'Go 调度器：G、M、P 的协作' },
        { slug: 'java-juc-aqs', title: 'Java 并发与 AQS' },
        { slug: 'csharp-async-await', title: 'C# async/await 与状态机转换' },
        { slug: 'rust-async-future', title: 'Rust async 与 Future：惰性状态机' },
      ],
    },
    {
      title: '第三部分 运行时与内存',
      subtitle: '加载、分配、回收与对象表示',
      chapters: [
        { slug: 'jvm-class-loading', title: 'JVM 类加载与字节码执行' },
        { slug: 'jvm-memory-and-gc', title: 'JVM 内存组织与垃圾回收' },
        { slug: 'go-memory-allocator', title: 'Go 内存分配与逃逸分析' },
        { slug: 'v8-hidden-class-ic', title: 'V8：隐藏类与内联缓存' },
        { slug: 'php-runtime-fpm', title: 'PHP 运行时与 FPM 请求模型' },
      ],
    },
  ],
};
