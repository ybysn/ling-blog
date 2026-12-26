---
title: 索引页结构：页目录、槽与分裂
slug: innodb-index-page-internals
date: 2026-10-22
description: InnoDB 数据页里到底存了什么：页头页尾、用户记录、页目录槽，以及插入导致页分裂时会发生什么，为什么自增主键更友好。
category: 数据库
tags: [InnoDB, 索引, B+树]
---

一条 SQL 只在页内多插了几行，整个索引的写入却慢下来，原因常常藏在 16KB 那一页的内部布局里。页头页尾、按主键升序串起的记录、每四到八条一组做成的槽，让页内查找能走二分；而某页装不下时，重排记录与拆分页目录的代价立刻显现。看清这一页里存了什么，自增主键为何比随机 UUID 更友好、单点插入为何让结构反复调整，都不必再死记。

## 一页的布局

InnoDB 以 16KB 的页为单位读写磁盘，索引的 B+ 树由这些页组成。一个索引页（也叫数据页）的布局大致是：

| 区域 | 大小 | 内容 |
|---|---|---|
| File Header | 38 字节 | 页号、上一页、下一页、页类型、LSN 等 |
| Page Header | 56 字节 | 页内记录数、堆顶位置、空闲空间位置、最后插入位置 |
| Infimum / Supremum | 26 字节 | 两条虚拟记录，页内记录的下界与上界 |
| User Records | 变长 | 真正的行记录，按主键顺序用单向链表串起来 |
| Free Space | 变长 | 尚未使用的空间 |
| Page Directory | 变长 | 页目录槽，每 4 到 8 条记录一个槽 |
| File Trailer | 8 字节 | 校验和，与页头呼应，防止写入只写了一半 |

页内的记录之间是**单向链表**（按索引键升序），页与页之间在 File Header 里用 `FIL_PAGE_PREV` 和 `FIL_PAGE_NEXT` 组成**双向链表**。这就是 B+ 树叶子层的全部结构：页内单链表，页间双链表，再加一层内部节点做导航。

```sql
-- 观察一个索引页的物理布局（需要在 InnoDB 运行时查看）
SELECT * FROM information_schema.INNODB_BUFFER_PAGE
WHERE SPACE_NAME = 'mydb/orders' AND PAGE_NUMBER = 3\G

-- 查看页内的记录数与插入方向
SHOW VARIABLES LIKE 'innodb_page_size';
```

`innodb_page_size` 在初始化实例时决定，之后不可改。常见值是 4K、8K、16K、32K、64K，16K 是默认，也是与磁盘块、操作系统页最匹配的选择。

## 页目录与二分查找

页内记录是单向链表，只能顺序找。若每页有几百条记录，逐条比对太慢。InnoDB 因此加了**页目录**（Page Directory）：把记录按 4 到 8 条分组，每组最后一个记录的位置存成一个**槽**（slot），槽本身按主键升序排列。

查找过程是先对槽做**二分查找**，定位到目标所在的组，再在该组内顺序遍历（最多 8 条）。这样页内查找的复杂度从 O(n) 降到 O(log n + 8)。槽里的指针存的是记录的相对页内偏移，所以页内记录可以移动而不破坏指针。

> 槽的数量不是固定的，InnoDB 在插入时动态维护：一组超过 8 条就分裂成两组，少于 4 条就与相邻组合并。页目录分裂与合并本身也有开销，所以频繁的单点插入会让页内结构反复调整。

这套结构决定了两个实践结论。第一，**页内查找很快**，所以 B+ 树的成本主要在「走多少层」而不是「页内找多久」；第二，**页分裂很贵**，因为它要重排页内记录和页目录，还可能要写新页。

## 记录格式与行溢出

以 MySQL 8.0 默认的 `DYNAMIC` 行格式为例，一条记录由变长字段长度列表、NULL 标志位、记录头信息（5 字节）、主键、事务 ID、回滚指针和用户列组成。记录头里有几个关键位：`deleted_flag` 标记已删除、`min_rec_flag` 标记内部节点最小记录、`n_owned` 表示该记录所属组有几条（只有槽对应的记录才非零）、`next_record` 是页内下一条记录的偏移。

当一行的总长度超过页能容纳的上限（约 8KB 左右）时，长列会被存到**溢出页**（off-page），主记录里只留一个 20 字节的指针。这就是 `DYNAMIC` 与 `COMPACT` 的差别：`DYNAMIC` 对长列更积极地外置，适合有 `TEXT`/`BLOB` 的表；`COMPRESSED` 还会压缩溢出页。

```sql
-- 查看行格式
SHOW TABLE STATUS LIKE 'orders'\G
-- 或
SELECT NAME, ROW_FORMAT FROM information_schema.INNODB_TABLES WHERE NAME = 'mydb/orders';
```

工程上要避免「大字段拖累主索引」：把 `TEXT`、`BLOB`、长 `JSON` 单独拆表，用主键关联。因为溢出页只在真正读该列时才访问，主索引可以保持紧凑，每页放更多行，B+ 树更矮。

## 页分裂与合并

当插入位置在页中间、页又已经满了时，InnoDB 会把这一页的记录分成两部分：一部分留在原页，另一部分移到新页，然后更新父节点、兄弟页的双向链表。这就是**页分裂**。

分裂的代价有三层：数据搬运、新页分配与写盘、父节点更新（可能连锁到根节点）。如果分裂过于频繁，还可能导致页的填充率长期偏低——一页只存了一半数据，同样的行数需要更多页，B+ 树变高、扫描变慢。

分裂的根源是**随机插入**。以 UUID 做主键为例：新主键落在索引的随机位置，几乎每次都插到页中间，命中满页的概率高，于是频繁分裂。而自增主键永远追加到最后一页的末尾，只在页满时才分裂，且分裂后前页仍然是满的，填充率高。

```sql
-- 对比两种主键的页填充率（8.0 中可用 information_schema 观察表空间页）
SELECT TABLE_NAME, ROW_FORMAT, TABLE_ROWS, DATA_LENGTH, INDEX_LENGTH
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'mydb';
```

`DATA_LENGTH / TABLE_ROWS` 大致反映平均每行占用空间，若远高于行实际大小，说明存在页空洞（碎片）。大量删除后尤其明显。这时可以 `ALTER TABLE orders ENGINE=InnoDB;` 或 `OPTIMIZE TABLE` 重建表来回收空间，代价是锁与 IO，线上要做在低峰或用 `pt-online-schema-change` 之类工具。

页的**合并**发生在删除时：若一页的记录几乎被删空，InnoDB 会把剩余记录并入兄弟页并释放该页。但合并的条件比较保守，阈值很低，所以删掉大量数据后通常不会立刻看到表变小——这跟文件系统的「删除不等于释放」是一个道理。

## 实践建议

- **主键用自增或趋势递增的值**。必须用 UUID 时选 `BINARY(16)` 而不是 `CHAR(36)`，并考虑 UUID v7 这类带时间前缀的版本，让插入尽量顺序。
- **主键要短**。每个二级索引的叶子节点都要存一份主键，主键长度翻倍，所有二级索引一起变大。
- **避免频繁更新主键**。更新主键等于删一行加一行，会触发页内删除与插入，最坏情况下还要分裂。
- **`innodb_fill_factor`** 可控制索引页的预留空间（默认 100，建议 80 到 90），给后续插入留余地，减少分裂。它只对重建索引时生效。
- **观察分裂**：`SHOW ENGINE INNODB STATUS` 的 `INSERT BUFFER AND ADAPTIVE HASH INDEX` 段有 `merges` 计数，`BUFFER POOL AND MEMORY` 段有页读写统计。`innodb_index_stats` 里的 `size` 变化趋势也能反映索引膨胀。

## 一个具体例子

假设 `orders` 表主键是 `id BIGINT AUTO_INCREMENT`，索引 `idx_user (user_id)`，插入顺序是先按自增主键追加、再按用户随机写入二级索引。这两条路径的行为完全不同：

| 索引 | 插入位置 | 分裂频率 | 页填充率 |
|---|---|---|---|
| 聚簇索引 `PRIMARY` | 永远在最后一页末尾 | 低（页满时才分裂） | 接近 100% |
| 二级索引 `idx_user` | `user_id` 的随机位置 | 高（经常插到满页中间） | 可能只有 50% 到 70% |

也就是说，**同一张表的不同索引，膨胀程度可以差很多**。用 `information_schema.INNODB_INDEXES` 结合 `INNODB_TABLES` 看 `INDEX_LENGTH` 与行数的比值，能粗略判断哪个索引更松散。

二级索引的分裂还有个额外代价：它要同时维护索引键和主键值两部分，分裂时两列都要搬运；如果主键很长，搬运量更大。这也是「主键要短」这条建议的另一重理由。

> 页分裂不是 bug，而是 B+ 树为维持有序性必须付的代价。能做的是让插入尽量顺序（趋势递增主键），或者预留空间（`innodb_fill_factor`），而不是试图消除它。

顺带一提，删除同样会改变页结构。`DELETE` 只把记录标为已删除并移出链表，空间留在页内成为空洞；这些空洞可以被后续插入复用，但不会被归还给文件系统。所以一张表反复增删之后，`DATA_LENGTH` 往往比实际数据量大很多，需要重建表才能压缩回去。判断是否需要重建的经验线是：空洞超过一半，或者表大小已经影响到备份与扫描速度。

## 参考资料

- MySQL 8.0 Reference Manual：InnoDB Page Structure
- MySQL 8.0 Reference Manual：InnoDB Row Formats
- 《MySQL 技术内幕：InnoDB 存储引擎》（第 2 版），第 2 章 InnoDB 存储引擎
- Jeremy Cole：InnoDB Page Structure 系列（blog.jcole.us）
