import type { Book } from '@/lib/books';

/** 《软件工程实践》：以变更的生命周期组织设计、验证、交付和运行。 */
export const softwareEngineeringPracticeBook: Book = {
  slug: 'software-engineering-practice',
  title: '软件工程实践',
  subtitle: '从设计决策到可靠发布：协作、验证与持续演进的方法',
  category: '工程实践',
  audience:
    '适合参与真实项目开发、评审和发布的读者。建议先读设计与协作部分，再读验证与演进；发布和运行部分需要基本的版本控制、API 与服务部署经验。各章提供判断依据与检查方法，具体流程应结合团队规模和风险等级裁剪。',
  preface: [
    '软件工程处理的不只是写出可运行代码，还包括让变更可以被理解、验证、发布和维护。一个决定从设计文档进入代码，经评审和测试形成制品，再进入生产环境，最后由观测信号和故障复盘反馈到下一轮设计。',
    '本书按变更的生命周期安排内容：先记录决策与接口契约，再讨论版本控制、依赖和协作，随后进入测试、重构和性能验证，最后讨论兼容演进、灰度发布、日志与复盘。流程的目的在于降低变更的不确定性，而不是增加文书工作。',
    '实践结论都有适用范围。主干开发需要快速集成和可靠测试配合，语义化版本不能代替兼容性设计，单元测试也不能覆盖所有集成风险。书中区分工程原则、工具能力和组织约定，避免把某个团队的流程当成普适答案。',
  ],
  references: [
    { title: 'Software Engineering at Google', author: 'Titus Winters, Tom Manshreck, Hyrum Wright 等', note: '大规模代码库、协作、测试与可持续演进的公开在线书' },
    { title: 'A Philosophy of Software Design', author: 'John Ousterhout', note: '模块、抽象、复杂性与设计决策' },
    { title: 'Refactoring, 2nd ed.', author: 'Martin Fowler', note: '重构、测试保护与代码结构改进' },
    { title: 'Pro Git, 2nd ed.', author: 'Scott Chacon, Ben Straub', note: 'Git 对象模型、分支和协作流程的公开教材' },
    { title: 'Semantic Versioning 2.0.0 与 Keep a Changelog', author: 'Tom Preston-Werner / Olivier Lacan', note: '版本号与变更记录的公开约定' },
  ],
  parts: [
    {
      title: '第一部分 设计与接口',
      subtitle: '把意图、契约和边界写成可讨论的决策',
      chapters: [
        { slug: 'adr-and-design-doc', title: '设计文档与架构决策记录' },
        { slug: 'rest-api-design', title: 'REST API：资源、表示与接口契约' },
        { slug: 'code-review-checklist', title: '代码评审：正确性、可读性与边界' },
      ],
    },
    {
      title: '第二部分 版本与协作',
      subtitle: '对象模型、集成节奏和依赖可复现性',
      chapters: [
        { slug: 'git-internals', title: 'Git 内部模型：对象、引用与分支' },
        { slug: 'trunk-based-development', title: '主干开发与分支策略' },
        { slug: 'monorepo-and-workspace', title: 'Monorepo 与工作区组织' },
        { slug: 'dependency-and-lockfile', title: '依赖管理与锁文件' },
      ],
    },
    {
      title: '第三部分 验证与演进',
      subtitle: '以测试、度量和受控重构降低变更风险',
      chapters: [
        { slug: 'unit-testing-principles', title: '单元测试原则与可测试设计' },
        { slug: 'profiling-and-benchmark', title: '性能剖析与基准测试' },
        { slug: 'tech-debt-and-refactoring', title: '技术债与重构策略' },
        { slug: 'database-migration-practice', title: '数据库迁移与不停机变更' },
      ],
    },
    {
      title: '第四部分 发布与运行',
      subtitle: '兼容演进、渐进交付和从故障中学习',
      chapters: [
        { slug: 'semantic-versioning-and-release', title: '语义化版本与发布流程' },
        { slug: 'api-versioning-compatibility', title: 'API 版本演进与向后兼容' },
        { slug: 'feature-flag-and-canary', title: '特性开关与灰度发布' },
        { slug: 'structured-logging-practice', title: '结构化日志与运行证据' },
        { slug: 'incident-postmortem', title: '故障复盘与 On-call 机制' },
      ],
    },
  ],
  appendix: [
    { slug: 'regex-practical-guide', title: '附录 A 正则表达式：匹配模型、模式与性能' },
  ],
};
