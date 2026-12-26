import type { Book } from '@/lib/books';

/** 《数据库系统原理》：系统概念为主，产品实现用于解释抽象机制。 */
export const databaseSystemsBook: Book = {
  slug: 'database-systems',
  title: '数据库系统原理',
  subtitle: '关系模型、查询处理、事务与恢复：数据库如何兑现承诺',
  category: '数据库',
  audience:
    '适合会编写基本 SQL、希望理解数据库内部机制的读者。第一部分不依赖特定产品；事务、索引和日志章节建议准备可自由操作的 MySQL 或 PostgreSQL 实验实例，用执行计划和并发会话来验证书中的行为。',
  preface: [
    '数据库并不只是把数据保存到磁盘。它要在多个用户同时读写、机器随时可能停止的条件下，维持数据的结构、可查询性与事务承诺。关系模型规定数据的逻辑形式，查询处理器决定如何取得结果，事务管理器决定哪些并发执行可以被接受，恢复系统则让已提交的修改在故障后仍然可恢复。',
    '本书先建立关系代数、SQL 和查询优化的共同基础，再讨论存储与索引，随后进入事务隔离、并发控制、日志与恢复。MySQL、PostgreSQL、Redis 等系统的实现放在相应原理之后：产品术语不能替代概念，特定版本的参数也不能当作永恒不变的数据库定律。',
    '书中的执行计划、锁和日志示例应在隔离环境中验证。观察实验时，需要同时记录产品、版本、隔离级别和表结构；脱离这些条件比较结论，往往会把实现差异误认为原理冲突。',
  ],
  references: [
    { title: 'Database System Concepts, 7th ed.', author: 'Abraham Silberschatz, Henry F. Korth, S. Sudarshan', note: '关系模型、事务、并发控制与恢复的主要编排参考' },
    { title: 'Fundamentals of Database Systems, 7th ed.', author: 'Ramez Elmasri, Shamkant B. Navathe', note: '数据建模与关系数据库基础' },
    { title: 'Database Management Systems, 3rd ed.', author: 'Raghu Ramakrishnan, Johannes Gehrke', note: '存储、索引与查询评估' },
    { title: 'Architecture of a Database System', author: 'Joseph M. Hellerstein, Michael Stonebraker, James Hamilton', note: '数据库系统各组件的整体结构；公开论文' },
    { title: 'MySQL 8.0 Reference Manual 与 PostgreSQL Documentation', author: 'Oracle / PostgreSQL Global Development Group', note: 'InnoDB、MVCC、锁、WAL 和执行计划的具体产品语义' },
  ],
  parts: [
    {
      title: '第一部分 数据模型与查询',
      subtitle: '从关系代数到代价驱动的查询处理',
      chapters: [
        { slug: 'relational-algebra', title: '关系模型与关系代数' },
        { slug: 'sql-logical-execution-order', title: 'SQL 的逻辑查询处理顺序' },
        { slug: 'query-optimizer-cost', title: '查询优化：统计信息、代价与计划选择' },
        { slug: 'mysql-join-algorithms', title: '连接算法：嵌套循环与哈希连接' },
        { slug: 'mysql-index-and-explain', title: '索引选择与执行计划解读' },
      ],
    },
    {
      title: '第二部分 存储与索引',
      subtitle: '页、缓冲池与磁盘上的数据结构',
      chapters: [
        { slug: 'innodb-index-page-internals', title: '索引页：记录、页目录与分裂' },
        { slug: 'innodb-buffer-pool', title: '缓冲池：缓存、替换与脏页' },
        { slug: 'sqlite-file-format', title: '嵌入式数据库的文件组织' },
        { slug: 'elasticsearch-inverted-index', title: '倒排索引与段：面向搜索的存储' },
        { slug: 'redis-data-structures', title: '内存数据库的对象与编码' },
      ],
    },
    {
      title: '第三部分 事务与并发控制',
      subtitle: '隔离、版本、锁与原子提交',
      chapters: [
        { slug: 'acid-and-transactions', title: '事务与 ACID：承诺及其边界' },
        { slug: 'transaction-isolation', title: '隔离级别、并发异常与快照' },
        { slug: 'mysql-mvcc-version-chain', title: 'InnoDB 多版本并发控制与版本链' },
        { slug: 'postgresql-mvcc-vacuum', title: 'PostgreSQL 多版本存储与空间回收' },
        { slug: 'mysql-locks', title: '锁、间隙与死锁检测' },
        { slug: 'mysql-redo-undo-binlog', title: 'undo、redo 与 binlog：三种日志的职责' },
      ],
    },
    {
      title: '第四部分 分布式数据与系统边界',
      subtitle: '复制、分区与跨节点一致性',
      chapters: [
        { slug: 'redis-cluster-slots', title: '数据分片：槽位、路由与迁移' },
        { slug: 'redis-persistence', title: '内存系统的持久化与故障恢复' },
        { slug: 'kafka-storage-and-isr', title: '日志存储、副本与同步副本集合' },
      ],
    },
  ],
  appendix: [
    { slug: 'read-write-separation', title: '附录 A 复制与读写分离的工程边界' },
    { slug: 'sharding-strategies', title: '附录 B 分库分表的工程决策' },
    { slug: 'cdc-and-data-sync', title: '附录 C 变更数据捕获与同步链路' },
  ],
};
