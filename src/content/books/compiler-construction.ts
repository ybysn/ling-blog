import type { Book } from '@/lib/books';

/** 《编译原理》：现有四章构成分册正文，工程专题不跨书重复收录。 */
export const compilerConstructionBook: Book = {
  slug: 'compiler-construction',
  title: '编译原理',
  status: 'wip',
  subtitle: '从源程序到中间表示：编译流程、语言分析与 SSA 优化',
  category: '计算机基础',
  audience:
    '适合具备数据结构和一门系统编程语言基础的读者。当前分册聚焦编译器的总体流程、词法分析、类型检查与 SSA 优化，按顺序阅读即可；语法分析的独立章节尚待扩充，不以空目录占位。可执行文件与链接加载的内容已收录于《计算机组成原理》附录，本书不重复收录。',
  preface: [
    '编译器把源语言的结构和语义转换为目标机器可执行的形式。这个过程需要同时处理语言规则、数据依赖与目标机约束，因此通常划分为可观察的若干阶段，并以中间表示连接前端、优化器和后端。',
    '本分册先用完整流程建立全局图景，再深入词法分析与有限自动机、类型检查与推导、SSA 形式的优化。可执行文件与链接加载作为工具链背景，可另行阅读《计算机组成原理》附录。它是一部持续编写的分册，不冒充已经覆盖全部编译原理主题的完整教材。',
    '形式化规则用于规定合法输入和合法变换，具体编译器选项则属于实现。LLVM IR 用作中间表示示例，但中间表示并不必然是 SSA，语法分析器也不能脱离文法和错误处理笼统地断言线性复杂度。',
  ],
  references: [
    { title: 'Compilers: Principles, Techniques, and Tools, 2nd ed.', author: 'Alfred V. Aho, Monica S. Lam, Ravi Sethi, Jeffrey D. Ullman', note: '词法、语法、语义、中间代码与优化的经典教材' },
    { title: 'Modern Compiler Implementation in C', author: 'Andrew W. Appel', note: '编译器实现、数据流和代码生成' },
    { title: 'Engineering a Compiler, 2nd ed.', author: 'Keith D. Cooper, Linda Torczon', note: '中间表示、分析与优化的工程视角' },
    { title: 'Static Single Assignment Book', author: '多位 SSA 研究者', note: 'SSA 构造、分析与优化的公开在线资料' },
    { title: 'LLVM Language Reference Manual', author: 'LLVM 项目', note: '中间表示的规范来源；ELF 与链接加载另见《计算机组成原理》附录' },
  ],
  parts: [
    {
      title: '第一部分 编译器结构',
      subtitle: '阶段划分、表示转换与工具链',
      chapters: [
        { slug: 'compiler-pipeline', title: '编译器流程：从源程序到目标代码' },
      ],
    },
    {
      title: '第二部分 语言分析',
      subtitle: '从字符序列到具有类型约束的结构',
      chapters: [
        { slug: 'lexical-analysis-regex', title: '词法分析、正则表达式与有限自动机' },
        { slug: 'type-checking-and-inference', title: '类型检查与类型推断' },
      ],
    },
    {
      title: '第三部分 中间表示与优化',
      subtitle: '静态单赋值、数据流与等价变换',
      chapters: [
        { slug: 'compiler-optimization-ssa', title: '编译器优化与 SSA 形式' },
      ],
    },
  ],
};
