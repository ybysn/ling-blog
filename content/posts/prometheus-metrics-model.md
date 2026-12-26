---
title: Prometheus 指标模型与 PromQL
slug: prometheus-metrics-model
date: 2026-10-22
description: 从时间序列的数据模型讲起，解释四种指标类型、PromQL 的向量运算与常用函数，以及基数爆炸这类坑。
category: 云原生
tags: [Prometheus, 监控, PromQL]
---

两条曲线看着该能相加，写进查询却吐出空结果——查询语言的多数困惑都从这行不通的算术开始。根子在于存储里最小的单位不是指标，而是一条由名字加若干维度标签唯一认出的序列；认清这一点，四种类型的语义和向量之间的配对规则才讲得通。文章从数据模型出发，走到计数器被重启打断后怎么办、直方图的桶边界如何划定，再落到常用函数各自的适用场合、告警规则的写法，以及标签无限膨胀这个必踩的坑。

## 数据模型：指标名加标签

Prometheus 存的是时间序列。每条序列由**指标名**和一组**标签**唯一确定，样本是 `(时间戳, float64 值)`。

```text
http_requests_total{job="api", instance="10.0.1.5:8080", method="GET", code="200"} 12345 @1700000000
```

`__name__` 是隐含标签，值就是指标名。指标名和标签名有字符集限制（`[a-zA-Z_:][a-zA-Z0-9_:]*` 与 `[a-zA-Z_][a-zA-Z0-9_]*`），标签值可以是任意 UTF-8。

这个模型的含义很明确：**标签是维度，指标名是度量**。同一个指标的不同标签组合是不同序列，不能拿来做算术混合——`rate(http_requests_total{code="200"}[5m]) + rate(http_requests_total{code="500"}[5m])` 会因为标签不匹配而返回空。这是 PromQL 的第一号困惑，解决办法是聚合函数或 `ignoring`/`on` 修饰符。

存储层的时间戳默认是毫秒精度，抓取间隔由 `scrape_interval` 决定（默认 1 分钟，生产常用 15 秒）。每次抓取都是一个样本，Prometheus 不做插值，所以**查询步长和抓取间隔要匹配**，`rate()` 的窗口至少要覆盖 4 个样本点。

> 标签基数（cardinality）是 Prometheus 最主要的容量约束。每一条不同的标签组合都是一条独立序列，占内存、占索引、占磁盘。序列数从 10 万涨到 100 万，内存通常从几 GB 涨到几十 GB。

## 四种指标类型

Prometheus 的指标类型只是客户端库的语义约定，存储层不区分——它只看序列。但类型决定了该怎么用：

| 类型 | 语义 | 典型指标 | 可否做 rate |
|---|---|---|---|
| Counter | 只增不减的累计值 | `http_requests_total` | 可以 |
| Gauge | 可增可减的瞬时值 | `node_memory_used_bytes` | 不可 |
| Histogram | 分桶计数 + 总和 + 计数 | `http_request_duration_seconds_bucket` | 用 `histogram_quantile` |
| Summary | 客户端算好的分位数 + 总和 + 计数 | `rpc_duration_seconds` | 分位数不可聚合 |

命名约定值得严格遵守：Counter 以 `_total` 结尾，单位放在名字末尾且用基本单位（`_seconds` 而不是 `_milliseconds`，`_bytes` 而不是 `_kb`）。这套约定不是为了好看，而是为了让别人不看代码就知道怎么查。

Counter 的坑是「重置」。进程重启后计数从 0 开始，原始值会掉。所以**Counter 永远不要直接看原始值**，必须用 `rate()` 或 `increase()`，它们能检测到下降并当作重置处理。

Histogram 的分桶边界必须在创建时就定好，改桶意味着历史数据不兼容。默认的 `prometheus_client` 桶是 `0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10`，对 HTTP 接口来说 2.5 秒以上那几档基本没意义，应该按 SLA 自定义。

```yaml
# 应用侧暴露指标（Python 客户端示例，prometheus_client 0.20.x）
# Histogram 的桶要覆盖真实延迟分布
from prometheus_client import Histogram
REQUEST_LATENCY = Histogram(
    "http_request_duration_seconds",
    "HTTP 请求耗时",
    ["method", "path"],
    buckets=(0.05, 0.1, 0.25, 0.5, 1.0, 2.5),
)
```

`path` 这种标签如果直接用原始 URL，会把 `/user/1`、`/user/2` 变成两条序列。必须先用路由模板归一化（`/user/:id`），否则立刻基数爆炸。

## PromQL 的核心语法

PromQL 的查询对象分四种：瞬时向量（`metric{...}`）、范围向量（`metric{...}[5m]`）、标量、字符串。绝大多数函数吃瞬时向量或范围向量。

选择器支持四种匹配符：`=`、`!=`、`=~`、`!~`，其中正则匹配是全匹配（相当于自动加了 `^...$`）。`__name__` 也能作为标签用 `{__name__=~"http_.*"}` 过滤。

**向量匹配**是 PromQL 里最需要理解的部分。两个向量做算术运算时，Prometheus 按标签集合一一对应，找不到对应的元素就被丢弃：

```text
# 错误：标签不同，结果为空
rate(http_requests_total{code="200"}[5m]) + rate(http_requests_total{code="500"}[5m])

# 正确：先聚合把标签对齐
sum by (job) (rate(http_requests_total[5m]))
```

匹配修饰符：`on(...)` 只按指定标签匹配，`ignoring(...)` 忽略指定标签，`group_left` / `group_right` 做多对一匹配（用于把指标信息和监控值关联起来）。

```text
# 每个 Pod 的内存使用量，附带所属节点的信息
container_memory_working_set_bytes{namespace="prod"}
  * on (node) group_left (instance)
node_uname_info
```

这类 `group_left` 写法在生产里极其常见：指标本身只带 `node` 标签，要关联 `node_uname_info` 里的 `instance` 才能看到主机名。**注意 `group_left` 要求左侧是「多」侧，右侧是「一」侧**，反了会报 `many-to-many matching not allowed`。

## 常用函数与它们的适用场景

| 函数 | 输入 | 用途 | 常见误用 |
|---|---|---|---|
| `rate(v[5m])` | Counter 范围向量 | 每秒增长率，处理重置 | 用于 Gauge 会得到无意义结果 |
| `irate(v[5m])` | Counter 范围向量 | 用最后两个点算瞬时速率 | 曲线抖动大，适合告警不适合画图 |
| `increase(v[5m])` | Counter 范围向量 | 窗口内增量，等价于 rate×窗口秒数 | 结果不是整数，因为外推 |
| `histogram_quantile(0.99, ...)` | Histogram 的 `_bucket` | 分位数 | 必须带 `le` 标签，否则返回 NaN |
| `sum by (x)` | 向量 | 按维度聚合 | 忘了加 `by`，把所有序列聚成一个值 |
| `topk(5, v)` | 向量 | 取前 N | 与 `by` 混用时语义易错 |
| `absent(v)` | 向量 | 为空时返回 1 | 用于「服务挂了」告警 |
| `predict_linear(v[1h], 3600)` | Gauge 范围向量 | 线性预测未来值 | 用于磁盘容量预测告警 |

`histogram_quantile` 的计算基于桶内均匀分布假设，所以桶边界太粗会让 P99 严重失真。一个常见现象是：P99 显示 0.5 秒，而实际最慢请求是 3 秒，因为 0.5 那一档的桶里混了大量样本，插值算出来就是 0.5。

`rate()` 的外推行为也值得记：窗口边界上的样本按比例外推，所以 `increase()` 的结果可能是 `3.4285714` 这种小数。不要试图把它 round 成整数当精确计数。

> 查询的复杂度与序列数成正比。一个 `{__name__=~".*"}` 的正则查询会扫描整个 TSDB 的索引，在百万级序列的实例上足以把查询拖到超时。查询要有明确的选择器，正则尽量收敛到具体的指标名前缀。

## 抓取配置与 relabeling

Prometheus 的 `scrape_configs` 是它最容易被写错的部分，尤其 `relabel_configs`：

```yaml
global:
  scrape_interval: 15s
  evaluation_interval: 15s

scrape_configs:
  - job_name: kubernetes-pods
    kubernetes_sd_configs:
      - role: pod
    relabel_configs:
      # 只抓带 prometheus.io/scrape=true 注解的 Pod
      - source_labels: [__meta_kubernetes_pod_annotation_prometheus_io_scrape]
        action: keep
        regex: "true"
      # 用注解里的端口替换默认端口
      - source_labels: [__meta_kubernetes_pod_annotation_prometheus_io_port,
                        __address__]
        action: replace
        regex: (.+);(.+):(\d+)
        replacement: $2:$1
        target_label: __address__
      - source_labels: [__meta_kubernetes_namespace]
        target_label: namespace
      - source_labels: [__meta_kubernetes_pod_name]
        target_label: pod
      - source_labels: [__meta_kubernetes_pod_label_app]
        target_label: app
```

几个必须理解的点：`action: keep` 是白名单过滤，不匹配的 target 直接丢弃；`__address__` 是特殊标签，决定了实际抓取的地址；`__meta_*` 前缀的标签在 relabel 完成后会被丢弃，所以要显式映射成 `namespace`、`pod` 这类持久标签。

**`relabel_configs` 和 `metric_relabel_configs` 的区别**常被混淆：前者在抓取之前作用于 target，能改变抓取目标；后者在抓取之后作用于样本，只能丢弃或改写标签，不能改变 target。想要在入库前丢掉某些高基数指标，用 `metric_relabel_configs`：

```yaml
    metric_relabel_configs:
      - source_labels: [__name__]
        regex: "go_gc_duration_seconds.*|process_.*"
        action: drop
```

## 告警规则与常见坑

```yaml
groups:
  - name: api.rules
    interval: 30s
    rules:
      - alert: ApiHighErrorRate
        expr: |
          sum(rate(http_requests_total{job="api", code=~"5.."}[5m]))
          /
          sum(rate(http_requests_total{job="api"}[5m])) > 0.05
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "API 5xx 比例超过 5%"
          description: "过去 5 分钟错误率 {{ $value | humanizePercentage }}"
      - alert: TargetDown
        expr: up == 0
        for: 2m
        labels:
          severity: critical
```

`for: 5m` 表示持续满足条件 5 分钟才触发，避免抖动误报。这个字段配合 `evaluation_interval` 一起看：评估间隔 15 秒、`for` 为 5 分钟，意味着至少 20 次评估都成立。

常见坑清单：

**基数爆炸**。用户 ID、请求 ID、完整 URL、错误消息原文做标签，都会让序列数爆炸。判断标准很简单：一个标签的取值数量应该是几百量级，不是几万。发现 `prometheus_tsdb_head_series` 异常增长时，先查哪个指标的标签基数最大——在 Prometheus 里查 `count by (__name__)({__name__=~".+"})` 排序。

**`up == 0` 不一定是服务挂了**。也可能是 Prometheus 自己抓不到（网络、DNS、防火墙）。要看 `up` 的 target 侧信息，以及 `scrape_duration_seconds`、`scrape_samples_scraped`。

**告警表达式不要用原始 Counter**。`http_requests_total > 100` 这种表达式会在进程重启后从成立变成不成立，造成「告警反复消失又出现」。

**`histogram_quantile` 要做 `le` 聚合**。跨实例算全局分位数必须先 `sum by (le)`：

```text
histogram_quantile(0.99,
  sum by (le) (rate(http_request_duration_seconds_bucket{job="api"}[5m]))
)
```

直接对多实例的 `_bucket` 求分位数会报错，因为 `le` 以外的标签（`instance`、`pod`）对不上。

**长期存储要单独考虑**。Prometheus 本地 TSDB 默认保留 15 天，且没有副本。生产上要么用 Prometheus 的 remote_write 送到 VictoriaMetrics、Thanos、Mimir，要么用 Prometheus Operator 配 Thanos sidecar。本地磁盘只适合当缓存。

## 参考资料

- Prometheus 官方文档：Data Model、Metric Types、Querying Basics（prometheus.io/docs/）
- Prometheus 官方文档：Histograms and Summaries、Relabeling
- Google SRE Book：Monitoring Distributed Systems（四个黄金信号）
- Prometheus 官方文档：Alerting Rules 与 `for` 字段语义
