import type { Book } from '@/lib/books';

/** 《计算机组成原理》：从程序可见的机器接口进入处理器、存储与 I/O。 */
export const computerOrganizationBook: Book = {
  slug: 'computer-organization',
  title: '计算机组成原理',
  subtitle: '数据表示、指令系统与存储层次：程序如何在硬件上执行',
  category: '计算机基础',
  audience:
    '适合具备一门高级语言基础、希望理解程序与硬件边界的读者。建议按部顺序阅读；处理器部分需要基本的布尔代数知识，存储层次部分需要理解二进制与地址计算。RISC-V 用作具体指令集示例，其他体系结构的差异在相关章节说明。',
  preface: [
    '高级语言的一条赋值语句，最终要变成处理器能够执行的指令、寄存器与存储器之间的数据移动。计算机组成研究这条转换链上的接口：数据怎样编码，指令怎样规定操作，处理器怎样并行执行，存储系统怎样在速度、容量与成本之间取得平衡。',
    '本书从数据表示与逻辑电路开始，经指令集和处理器数据通路，进入流水线、存储层次与输入输出。性能结论均附前提与计算过程：平均访存时间不等于某一级存储的延迟，流水线的加速比也不能脱离冒险和停顿单独讨论。',
    'RISC-V 提供了简洁而公开的实例，Linux 与性能计数器用于观察真实系统。体系结构手册规定硬件保证，微体系结构实现决定具体性能，两者在本书中分别处理；不把某一处理器的行为推广为所有机器的共同规律。',
  ],
  references: [
    { title: '计算机组成与设计：硬件/软件接口（RISC-V 版）', author: 'David A. Patterson, John L. Hennessy', note: '指令系统、数据通路、流水线与存储层次的主要编排参考' },
    { title: '计算机体系结构：量化研究方法，第 6 版', author: 'John L. Hennessy, David A. Patterson', note: '性能分析、存储层次和并行结构的进一步阅读' },
    { title: '深入理解计算机系统，第 3 版', author: 'Randal E. Bryant, David R. O’Hallaron', note: '程序表示、链接、加载及存储器山等系统视角' },
    { title: 'The RISC-V Instruction Set Manual', author: 'RISC-V International', note: '指令、特权架构与扩展的规范来源' },
    { title: 'What Every Programmer Should Know About Memory', author: 'Ulrich Drepper', note: '存储器访问与程序优化的公开技术报告' },
  ],
  parts: [
    {
      title: '第一部分 数据与逻辑',
      subtitle: '从比特编码到组合逻辑与时序逻辑',
      chapters: [
        { slug: 'boolean-logic-and-gates', title: '布尔代数、逻辑门与组合电路' },
        { slug: 'number-representation', title: '整数与实数的机器表示' },
        { slug: 'floating-point-ieee754', title: 'IEEE 754：格式、舍入与特殊值' },
        { slug: 'endianness-and-alignment', title: '字节序、数据对齐与内存布局' },
      ],
    },
    {
      title: '第二部分 指令与处理器',
      subtitle: '指令集抽象、数据通路与流水线执行',
      chapters: [
        { slug: 'instruction-set-architecture', title: '指令集架构：软件与硬件的接口' },
        { slug: 'riscv-instruction-set', title: 'RISC-V：模块化指令集与汇编表示' },
        { slug: 'cpu-pipeline', title: '处理器流水线：划分、吞吐与停顿' },
        { slug: 'pipeline-hazard-and-branch-prediction', title: '流水线冒险、转发与分支预测' },
      ],
    },
    {
      title: '第三部分 存储系统',
      subtitle: '局部性、缓存、一致性与持久介质',
      chapters: [
        { slug: 'cache-memory-hierarchy', title: '存储层次与高速缓存' },
        { slug: 'cache-coherence-mesi', title: '多核缓存一致性与 MESI 协议' },
        { slug: 'hdd-and-ssd-internals', title: '持久存储：机械硬盘与固态硬盘' },
      ],
    },
    {
      title: '第四部分 并行机器',
      subtitle: '线程级并行与吞吐导向的计算组织',
      chapters: [
        { slug: 'gpu-architecture-and-cuda', title: 'GPU 体系结构与 CUDA 执行模型' },
      ],
    },
  ],
  appendix: [
    { slug: 'elf-file-format', title: '附录 A ELF：可执行文件中的段与节' },
    { slug: 'linker-and-loader', title: '附录 B 链接与加载：从目标文件到进程映像' },
  ],
};
