import type { Book } from '@/lib/books';

/** 《分布式系统原理与实践》：先建立正确性与故障模型，再讨论工程组合。 */
export const distributedSystemsBook: Book = {
  slug: 'distributed-systems',
  title: '分布式系统原理与实践',
  subtitle: '一致性、复制、共识与故障：跨节点协作的设计边界',
  category: '分布式系统',
  audience:
    '适合熟悉网络通信、数据库事务和基本并发概念的读者。先读第一部分建立故障与一致性语言，再进入共识、事务和可靠交互；工程部分依赖前面的保证与边界。读者应能区分进程崩溃、网络延迟、消息重复和时钟偏移，而不把它们统称为“网络不好”。',
  preface: [
    '分布式系统由独立节点通过消息传递协作。单个节点的成功不再等于整个操作的成功：请求可能已经执行而响应丢失，两个节点可能看到不同的事件顺序，协调者也可能在提交前停止工作。设计的起点不是挑选组件，而是说明系统要维持什么性质、容忍哪些故障，以及无法接受哪些结果。',
    '本书先介绍一致性与可用性的边界，再讨论分区、共识和原子提交，最后进入消息、重试、限流、可观测性与跨地域架构。工程模式不是互相独立的功能清单；异步重试会要求幂等，副本延迟会影响读一致性，缓存更新又会引入额外的一致性窗口。',
    '理论结论需要与其模型一起理解。CAP 讨论网络分区发生时的一致性与可用性取舍，不是任意时刻只能在三个性质中选两个；Raft 的多数派同意也不自动解决应用层的重复执行。实现与部署章节应结合故障注入和并发验证，而不能只依据正常路径演示。',
  ],
  references: [
    { title: 'Designing Data-Intensive Applications', author: 'Martin Kleppmann', note: '复制、分区、一致性与批流处理的系统性参考' },
    { title: 'Distributed Systems, 4th ed.', author: 'Maarten van Steen, Andrew S. Tanenbaum', note: '分布式系统的模型、通信、协调与容错；作者提供开放电子版' },
    { title: '分布式系统：概念与设计，第 5 版', author: 'George Coulouris 等', note: '系统模型、时间、复制与安全' },
    { title: 'In Search of an Understandable Consensus Algorithm (Extended Version)', author: 'Diego Ongaro, John Ousterhout', note: 'Raft 的角色、日志复制与安全性原始论文' },
    { title: 'RFC 9110、The Raft Site 与 Jepsen Analyses', author: 'IETF / Raft 社区 / Jepsen', note: '协议语义、共识资料和分布式系统故障分析' },
  ],
  parts: [
    {
      title: '第一部分 系统模型与一致性',
      subtitle: '故障、时间、数据分布与一致性承诺',
      chapters: [
        { slug: 'cap-and-base', title: 'CAP、BASE 与一致性模型' },
        { slug: 'snowflake-id-and-clock', title: '时间、时钟与分布式标识符' },
        { slug: 'consistent-hashing', title: '分区与一致性哈希：键到节点的映射' },
        { slug: 'cache-problems', title: '缓存失效：穿透、并发重建与过期分布' },
        { slug: 'bloom-filter-and-cache', title: '布隆过滤器与缓存保护' },
      ],
    },
    {
      title: '第二部分 共识与事务',
      subtitle: '成员表决、原子提交与跨分区协调',
      chapters: [
        { slug: 'consensus-raft', title: '共识与 Raft：任期、日志复制和多数派' },
        { slug: 'distributed-transactions-2pc', title: '原子提交与两阶段提交' },
        { slug: 'saga-and-tcc', title: '长事务：Saga、补偿与 TCC' },
        { slug: 'distributed-lock', title: '分布式互斥：租约、隔离令牌与故障边界' },
      ],
    },
    {
      title: '第三部分 可靠交互',
      subtitle: '重复、顺序、背压与资源保护',
      chapters: [
        { slug: 'message-queue-basics', title: '消息队列：异步解耦与投递语义' },
        { slug: 'idempotency-and-retry', title: '幂等、重试与至少一次执行' },
        { slug: 'priority-queue-and-delay', title: '延迟消息与定时调度' },
        { slug: 'backpressure-and-flow-control', title: '背压与流量控制：传播处理能力' },
        { slug: 'rate-limiting-algorithms', title: '准入控制：限流算法与配额分配' },
        { slug: 'circuit-breaker-and-bulkhead', title: '熔断、降级与故障隔离' },
      ],
    },
    {
      title: '第四部分 系统组织与运行',
      subtitle: '服务边界、可观测性与跨地域部署',
      chapters: [
        { slug: 'api-gateway-and-bff', title: '服务入口：API 网关与面向前端的后端' },
        { slug: 'service-mesh-and-sidecar', title: '服务网格：Sidecar、流量治理与控制面' },
        { slug: 'distributed-tracing', title: '分布式追踪：上下文、跨度与因果关系' },
        { slug: 'multi-region-architecture', title: '多地域部署：故障域、数据位置与流量切换' },
      ],
    },
  ],
};
