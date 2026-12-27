import type { Book } from '@/lib/books';

/**
 * 《操作系统导论》
 * 编排参照 OSTEP 的虚拟化、并发、持久化三大主题。
 * 只收录已经成稿的条目；远程访问等系统管理内容置于附录，不混入核心原理。
 */
export const operatingSystemsBook: Book = {
  slug: 'operating-systems',
  title: '操作系统导论',
  subtitle: '虚拟化、并发与持久化：从系统调用到文件系统',
  category: '操作系统',
  audience:
    '适合具备基本编程经验、希望建立操作系统整体框架的读者。建议按部顺序阅读；第二部分的虚拟内存依赖第一部分对地址空间和进程的理解，第三部分需要基本的离散数学与并发概念。示例主要使用 Linux，但原理不局限于某一种内核。',
  preface: [
    '操作系统同时承担两项看似相反的任务：向应用程序提供稳定、方便的抽象，又在多个程序之间安全地分配有限的硬件资源。进程让程序拥有独立的执行环境，虚拟内存让地址空间可以连续而物理页不必连续，文件让字节在计算结束后仍能保存。理解这些抽象如何兑现，比记住接口名称更重要。',
    '本书以 OSTEP 的三个主题组织内容：先讨论 CPU 与内存的虚拟化，再讨论并发执行带来的交错与等待，最后进入设备、文件系统和崩溃一致性。每章先说明要解决的问题，再引入机制与代价；观察命令用于验证机制，不把某次运行的结果当作普遍定律。',
    'Linux 的进程、页表和文件系统为本书提供了大量实例，但具体实现会随硬件、内核版本和配置变化。涉及接口语义时，以相应体系结构手册、内核文档与 man-pages 为准；涉及算法时，则明确其前提、不变量和性能边界。',
  ],
  references: [
    { title: 'Operating Systems: Three Easy Pieces', author: 'Remzi H. Arpaci-Dusseau, Andrea C. Arpaci-Dusseau', note: '三部分结构及虚拟化、并发、持久化的主要编排参考；作者在 ostep.org 开放章节' },
    { title: 'Operating System Concepts, 10th ed.', author: 'Abraham Silberschatz, Peter B. Galvin, Greg Gagne', note: '进程、同步、内存管理与存储系统的概念参考' },
    { title: 'Modern Operating Systems, 4th ed.', author: 'Andrew S. Tanenbaum, Herbert Bos', note: '系统结构、设备与文件系统的比较视角' },
    { title: 'The Linux Programming Interface', author: 'Michael Kerrisk', note: 'Linux 与 POSIX 接口语义；配合 Linux man-pages 使用' },
    { title: 'xv6: a simple, Unix-like teaching operating system', author: 'Russ Cox, Frans Kaashoek, Robert Morris', note: '教学内核与源码阅读入口' },
  ],
  parts: [
    {
      title: '第一部分 虚拟化',
      subtitle: '进程、地址空间、调度与内存管理',
      chapters: [
        { slug: 'os-intro-system-call', title: '操作系统的角色：用户态、内核态与系统调用' },
        { slug: 'process-vs-thread', title: '进程与线程：资源共享与独立执行' },
        { slug: 'fork-and-copy-on-write', title: '进程创建与写时复制' },
        { slug: 'cpu-scheduling', title: '处理器调度：周转、响应与公平' },
        { slug: 'ipc-mechanisms', title: '进程间通信：管道、消息与共享内存' },
        { slug: 'virtual-memory-paging', title: '虚拟内存与分页' },
        { slug: 'page-replacement', title: '页面置换：从最优策略到时钟算法' },
        { slug: 'mmap-and-file-mapping', title: '内存映射文件与匿名映射' },
        { slug: 'page-cache-and-writeback', title: '页缓存与脏页回写' },
      ],
    },
    {
      title: '第二部分 并发',
      subtitle: '交错执行、互斥、条件同步与死锁',
      chapters: [
        { slug: 'concurrency-bugs', title: '并发执行与正确性：竞态和原子性' },
        { slug: 'synchronization-locks', title: '互斥与锁：原子指令、自旋和休眠' },
        { slug: 'futex-and-mutex', title: '从 futex 到互斥锁：用户态与内核态的协作' },
        { slug: 'condition-variables-semaphores', title: '条件变量与信号量：等待、通知和顺序' },
        { slug: 'deadlock', title: '死锁：必要条件、检测与避免' },
        { slug: 'signal-and-io-uring', title: '信号与异步 I/O：事件如何抵达程序' },
      ],
    },
    {
      title: '第三部分 持久化',
      subtitle: '设备交互、文件组织与崩溃一致性',
      chapters: [
        { slug: 'io-devices-interrupts', title: 'I/O 设备、中断与直接内存访问' },
        { slug: 'disk-scheduling', title: '磁盘调度与存储介质特性' },
        { slug: 'file-system-inode', title: '文件系统：inode、目录与数据块' },
        { slug: 'filesystem-journaling', title: '日志文件系统与崩溃一致性' },
      ],
    },
    {
      title: '第四部分 系统结构与隔离',
      subtitle: '从启动、内核机制到虚拟化',
      chapters: [
        { slug: 'boot-process', title: '系统启动：从固件到用户空间' },
        { slug: 'kernel-boot-initramfs', title: '内核引导与初始内存文件系统' },
        { slug: 'linux-kernel-module', title: '内核模块与驱动的边界' },
        { slug: 'xv6-os-tour', title: 'xv6：在教学内核中重读操作系统' },
        { slug: 'virtualization-containers', title: '操作系统虚拟化：隔离与资源控制' },
        { slug: 'namespace-and-cgroup', title: 'namespace 与 cgroup：隔离及资源核算' },
        { slug: 'linux-permission-selinux', title: '权限模型与强制访问控制' },
        { slug: 'ebpf-observability', title: 'eBPF：受验证的内核可编程观测' },
      ],
    },
  ],
  appendix: [
    { slug: 'linux-troubleshooting', title: '附录 A Linux 系统观测与排障方法' },
    { slug: 'systemd-internals', title: '附录 B systemd 的单元与依赖模型' },
    { slug: 'ssh-keys-and-tunnels', title: '附录 C SSH 密钥认证与端口转发' },
  ],
};
