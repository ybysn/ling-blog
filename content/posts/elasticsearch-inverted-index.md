---
title: Elasticsearch 倒排索引与段合并
slug: elasticsearch-inverted-index
date: 2026-10-17
description: 倒排索引如何把词项映射到文档、分析器怎样决定分词结果、不可变段与合并策略如何影响写入与查询性能，以及常见建模坑。
category: 数据库
tags: [Elasticsearch, 倒排索引, 检索]
---

在搜索框里敲两个词，引擎并没有把全部文档翻一遍，而是取出两张词项清单求交集——这份「词指向文档」的映射正是倒排结构最擅长的事。代价落在了别处：怎么切词由分析器说了算，段文件写出去就不再改动，删除不过是盖个记号，空间要等到后台合并才真正收回。文章顺着这几处讲下去，说明分词如何左右检索结果、段与合并怎样同时牵动写入和查询、分片该在创建时怎么定，以及相关性打分与建模上的常见失误。

## 倒排索引是什么

正排索引是「文档 → 包含哪些词」，倒排索引反过来是「词 → 出现在哪些文档」。搜索时先查词，直接拿到文档列表，避免扫描全部文档。

一个简化的倒排索引长这样：

| 词项（term） | 文档列表（posting list） |
|---|---|
| mysql | [1, 3, 7] |
| 索引 | [1, 2, 3] |
| 分片 | [2, 7] |

posting list 里还可以带更多信息：词频（用于相关性打分）、位置（用于短语查询 `"索引 分片"`）、偏移量（用于高亮）。带位置信息的索引叫 positional index，存储成本更高，但支持短语与邻近查询——这是 `index_options` 参数控制的。

检索过程就是把多个词项的 posting list 做交集、并集、差集：`mysql AND 索引` 是交集，`mysql OR 分片` 是并集。文档 ID 用差值编码（delta encoding）压缩，所以 posting list 可以很小、很快。

> 倒排索引擅长「找包含某些词的文档」，不擅长「范围扫描」和「排序取前 N」。这两类需求靠 doc values（列式存储）实现，本质上是正排结构。理解「倒排用于过滤、doc values 用于排序聚合」是理解 ES 查询性能的基础。

## 分析器：分词决定一切

写入时文本字段会经过**分析器**（analyzer）处理，依次做三件事：字符过滤（去掉 HTML 标签）、分词（切成词项）、词项过滤（转小写、去停用词、加同义词）。查询时对查询串做同样的处理，两边才能匹配上。

标准分词器对中文很不友好：`"数据库索引"` 会被切成 `"数据库索引"` 一个整词（按空格和标点切），搜 `"索引"` 匹配不到。中文场景要用 `ik_max_word`（细粒度）或 `ik_smart`（粗粒度）这类插件，或者用内置的 `icu_tokenizer`。

```text
标准分词器:  数据库索引  → [数据库索引]
ik_max_word: 数据库索引  → [数据库, 数据, 库, 索引]
ik_smart:    数据库索引  → [数据库, 索引]
```

索引时的分析器与查询时的分析器可以不同：索引时用细粒度（`ik_max_word`）提高召回，查询时用粗粒度（`ik_smart`）提高精度。这是中文搜索里非常常见的配置。

```bash
# 测试分析器的分词结果（最常用的调试命令）
curl -X POST "localhost:9200/_analyze?pretty" -H 'Content-Type: application/json' -d'
{
  "analyzer": "ik_max_word",
  "text": "数据库索引"
}'
```

分词的坑主要有三个：**索引与查询分析器不一致**导致搜不到；**`keyword` 与 `text` 用错**导致聚合失败（`text` 字段默认不做聚合，要用 `keyword` 子字段）；**`max_result_window` 限制**（默认 10000 条）导致深分页报错。

## 段（segment）与不可变性

ES 的每个分片是一个 Lucene 索引，由多个**段**组成。段是**不可变**的：写入时先生成新段，删除时只在旧段上打 `.del` 标记（标记删除），更新等于「标记旧文档 + 写入新文档」。不可变带来三个好处：不需要加锁、可以缓存、可以被文件系统缓存直接利用。

但不可变也有代价：**删除和更新的空间不会立刻释放**，只有段合并（merge）时才真正回收。这就是为什么频繁更新同一批文档后，索引大小会膨胀——同一文档有多个版本散落在不同段里。

写入路径分两步：先写**事务日志**（translog，保证崩溃可恢复），再进内存缓冲；默认每 1 秒 `refresh` 一次，把内存缓冲变成可搜索的新段。这就是 ES「近实时」的来源——写入后不是立刻能搜到，要等 refresh。

| 参数 | 默认值 | 影响 |
|---|---|---|
| `refresh_interval` | 1s | 越短越实时，写入吞吐越低 |
| `index.translog.durability` | `request` | 每次请求都刷 translog，可靠但慢 |
| `index.translog.sync_interval` | 5s | `async` 模式下的刷盘间隔 |
| `index.number_of_shards` | 1（7.0+ 默认） | 决定并行度，创建后不可改 |

> 批量导入数据时把 `refresh_interval` 设为 `-1`、导入完再恢复，是标准做法，能把写入速度提升数倍。同理，`translog.durability` 设为 `async` 只适合可重新导入的数据——它意味着崩溃可能丢最后几秒的数据。

## 段合并与性能

段越多，查询越慢（每个段都要查一次），内存占用也越高。Lucene 的后台合并策略（Tiered Merge Policy）会自动把小段合并成大段，但合并是 IO 与 CPU 密集的操作。

```bash
# 查看段信息（7.x+ 用 _segments 或 _cat/segments）
curl -s "localhost:9200/_cat/segments/orders?v" | head

# 强制合并（耗时长、占磁盘，只在必要时用）
curl -X POST "localhost:9200/orders/_forcemerge?max_num_segments=1"

# 关闭自动刷新做批量导入
curl -X PUT "localhost:9200/orders/_settings" -H 'Content-Type: application/json' -d'
{"index": {"refresh_interval": "-1", "number_of_replicas": 0}}'
```

`_forcemerge` 有几个注意点：对**只读索引**做没问题，对持续写入的索引做会与后台合并争抢资源；合并期间磁盘占用会短暂翻倍；对时间序列索引（按天滚动的日志）做 forcemerge 到 1 个段是常规优化，但要注意只对「不再写入」的索引做。

## 分片设计与常见坑

分片数在索引创建后**不能改**，只能 `_reindex` 或 `_split`/`_shrink`（7.x+ 支持），这是最容易踩的坑。经验规则是：单个分片大小控制在 10GB 到 50GB，分片数按「节点数 × 1 到 2 倍」起步，不要一上来就按天分 100 个分片。

| 坑 | 现象 | 处理 |
|---|---|---|
| 分片过多 | 集群状态不稳、查询变慢 | 减少分片，用 `_shrink` 或重建 |
| `text` 字段聚合 | 报 `fielddata is disabled` | 用 `keyword` 子字段，或开启 `fielddata`（慎用） |
| 深分页 | `Result window is too large` | 用 `search_after` 或 `scroll` |
| 映射冲突 | 同名字段类型不一致 | 统一 mapping，用 `dynamic: strict` 显式声明 |
| 大量更新 | 段膨胀、磁盘涨 | 减少更新频率，或用「版本号 + 覆盖写」的建模方式 |

Mapping 的一个实践建议是**显式声明字段类型**，关闭 `dynamic` 或设为 `strict`。默认 `dynamic: true` 会让 ES 自动推断类型，比如字符串会被映射成 `text` 加一个 `.keyword` 子字段；但一旦某条文档的字段值是数字，就会被推断成 `long`，后续写入字符串就会报错。生产索引一定要自己写 mapping。

关于查询性能，还要知道 **`_source` 与 `stored_fields` 的区别**：`_source` 是原始 JSON，默认开启，用于返回文档原文；如果只需要几个字段，可以在 mapping 里设 `_source: {enabled: false}` 或查询时用 `_source: ["field1"]` 过滤。关闭 `_source` 能省磁盘，但会失去 reindex 和脚本更新（`update_by_query`）的能力，要权衡。

## 查询的相关性打分

过滤（filter）与打分（query）是两种不同的执行路径：`term`、`range` 这类**结构化条件**放在 `filter` 里不参与打分，可以被缓存；`match`、`multi_match` 这类**全文查询**参与相关性计算，结果按 `_score` 排序。

打分用的 BM25（Elasticsearch 5.x 起取代 TF-IDF）考虑三个因素：词在本文档出现的频率、词在多少文档里出现（越少见越有区分度）、以及字段长度（长文档要归一化，避免长文档靠篇幅取胜）。

```bash
curl -X POST "localhost:9200/orders/_search?pretty" -H 'Content-Type: application/json' -d'
{
  "query": {
    "bool": {
      "must":   [{"match": {"title": {"query": "索引", "boost": 2}}}],
      "filter": [{"term": {"status": "published"}}, {"range": {"created_at": {"gte": "2026-01-01"}}}]
    }
  }
}'
```

这段查询的要点是：把能放进 `filter` 的条件都放进去。`filter` 里的条件不参与打分，结果可以被节点的 query cache 缓存，性能比放在 `must` 里好得多。这是 ES 查询优化的第一原则，也是最容易被忽略的一条——很多人把所有条件都写成 `match`，导致每个查询都要算一遍打分。

另外 `_score` 在分片之间是不可比的：不同分片的 IDF 计算基于各自分片的数据，所以同一查询在两个分片上可能给出不同的分数。默认的 `search_type=query_then_fetch` 会把各分片的前 N 条结果拿回协调节点重新排序，但分数本身仍是分片内的值。要精确对比相关性，可以用 `dfs_query_then_fetch` 先做一次全局词频统计——代价是多一轮网络往返。

## 参考资料

- Elasticsearch 官方文档：Inverted Index
- Elasticsearch 官方文档：Text Analysis / Analyzers
- Elasticsearch 官方文档：Merging / Force Merge
- Lucene 官方文档：TieredMergePolicy
