---
title: 可观测性三件套：日志、指标与链路追踪
slug: observability-three-pillars
date: 2026-11-06
description: 日志、指标、链路追踪各自回答什么问题？讲清数据形态、基数陷阱、采样与 OpenTelemetry 统一采集。
category: 云原生
tags: [可观测性, 监控, 云原生]
---

面板上每项指标都正常，用户却在报错——预先想好的问题答不了没预料到的故障。指标、日志与链路追踪因此并非可以互相顶替的备选件，它们各自照亮问题的一个侧面。这篇对比它们各自的数据形态与成本来源，讲清指标为何最怕基数、日志为何要先结构化，以及采样与成本怎么权衡，最后落到用开放标准统一采集，以及 SLI、SLO 的用法。

## 监控与可观测性不是一回事

监控是**预先知道要问什么**：CPU 使用率、错误率、延迟。可观测性是**面对没预料到的问题也能问出答案**。前者靠固定面板，后者靠足够丰富、可自由组合的高维数据。

三件套不是三个可选的工具，而是三种回答问题的角度：

| 维度 | 回答的问题 | 数据形态 | 成本主要来自 |
|---|---|---|---|
| 指标 Metrics | 有没有问题、趋势如何 | 聚合的数值时间序列 | 时间序列基数 |
| 日志 Logs | 具体发生了什么 | 离散的事件文本 | 存储量与写入吞吐 |
| 链路 Traces | 请求慢在哪一跳 | 带 span 的调用树 | 采样率与 span 数 |

排查一个线上问题，典型路径是：**指标发现异常 -> 链路定位到哪一跳 -> 日志看到具体原因**。

## 指标：便宜但会被基数拖垮

指标的核心优势是体积小、可长期保留、能快速聚合。Prometheus 的拉取模型和 PromQL 是当前事实标准。

```yaml
scrape_configs:
  - job_name: api
    metrics_path: /metrics
    static_configs:
      - targets: ['api:9090']
```

应用侧暴露一个 `/metrics` 端点，用直方图记录延迟：

```python
from prometheus_client import Counter, Histogram, start_http_server

REQUESTS = Counter("http_requests_total", "total requests", ["method", "route", "status"])
LATENCY = Histogram("http_request_duration_seconds", "request latency", ["route"])

def handle(route, method):
    with LATENCY.labels(route=route).time():
        ...
    REQUESTS.labels(method=method, route=route, status="200").inc()
```

**基数陷阱**是这里唯一的必修课：每个 label 的每个不同取值组合都是一条独立时间序列。把 `user_id`、`request_id`、原始 URL 路径放进 label，序列数会随流量线性爆炸，Prometheus 直接 OOM。label 只放**取值有限且可枚举**的维度：方法、状态码、路由模板（`/users/{id}` 而不是 `/users/12345`）。

告警要盯「用户感受」而不是「机器状态」：

- 延迟：`histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket[5m])) by (le, route))`
- 错误率：`sum(rate(http_requests_total{status=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))`

CPU 90% 而延迟正常，通常不该叫醒人。Google SRE 的做法是把**症状**（延迟、错误率、饱和度）作为分页告警，把**原因**指标只作为看板。

## 日志：结构化之后才可用

日志最大的问题不是量，而是**不可检索**。一行 `2026-11-06 12:00:01 ERROR 用户登录失败` 无法按用户、按请求过滤。结构化日志把关键字段变成可查询的键：

```python
import json, logging

logger = logging.getLogger("api")

def log_event(event, **fields):
    logger.info(json.dumps({"event": event, "trace_id": fields.pop("trace_id", None), **fields}, ensure_ascii=False))

log_event("login_failed", user_id=42, reason="bad_password", trace_id="4bf92f3577b34da6")
```

实践要点：

- **输出到 stdout**，由采集器统一收走（容器场景不要自己写日志文件）。
- **统一字段名**：`trace_id`、`span_id`、`request_id` 全服务一致，否则跨服务串联无从谈起。
- **日志级别要克制**：生产 INFO 起步，DEBUG 通过动态配置临时打开。
- **别打印敏感信息**：密码、令牌、身份证、银行卡。脱敏在写入前做，不在查询时做。

日志和链路打通的关键就是同一套 `trace_id`：在 Kibana/Loki 里按 trace_id 过滤，能看到这次请求在所有服务里的全部日志。

## 链路追踪：请求的调用树

一个 trace 由若干 span 组成，每个 span 有开始时间、耗时、属性和父子关系。核心概念只有三个：

- `trace_id`：整条链路的唯一标识，跨进程透传。
- `span_id`：单个操作的标识，`parent_span_id` 指向调用者。
- `context propagation`：通过 HTTP 头（W3C `traceparent`）在服务间传递。

W3C 标准的 `traceparent` 形如：

```http
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
```

依次是版本、32 位 trace_id、16 位 parent_id、标志位。只要所有服务都按这个格式透传，不同厂商的追踪系统也能拼出完整链路。

**采样**是追踪落地的现实约束：全量采集成本过高。常见做法是头部采样（按比例，简单但可能漏掉慢请求）和尾部采样（在收集端判断，保留错误与慢请求）。生产上更推荐尾部采样，因为排障时最需要的恰恰是那 1% 的异常请求。

## OpenTelemetry：把采集和厂商解耦

过去每种后端（Jaeger、Zipkin、Datadog）各有一套 SDK。OpenTelemetry 把 API、SDK、协议（OTLP）标准化，采集端只需配置一个 Collector，后端可以随时换。

```yaml
receivers:
  otlp:
    protocols:
      grpc:
      http:
processors:
  batch:
  tail_sampling:
    policies:
      - name: errors
        type: status_code
        status_code: {status_codes: [ERROR]}
      - name: slow
        type: latency
        latency: {threshold_ms: 500}
      - name: baseline
        type: probabilistic
        probabilistic: {sampling_percentage: 5}
exporters:
  otlp:
    endpoint: tempo:4317
service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [tail_sampling, batch]
      exporters: [otlp]
```

## 按症状选工具

| 症状 | 先看什么 | 为什么 |
|---|---|---|
| 整体 5xx 上升 | 指标（错误率按路由） | 立刻看出影响面与起始时间 |
| 某个接口 P99 变慢 | 链路追踪 | 定位到具体哪一跳、哪条 SQL |
| 单个用户报错 | 日志（按 trace_id 或 user_id） | 看到确切异常信息 |
| 偶发、无法复现 | 链路 + 日志关联 | 用 trace_id 串联全链路 |
| 容量规划 | 指标长期趋势 | 需要保留周期长、聚合度高的数据 |

一个容易忽略的点：**三者要有共同的关联键**。指标里带 `trace_exemplar`、日志里带 `trace_id`、链路里带服务名与实例标签，才可能从一条告警曲线点进一条具体日志。

## SLI、SLO 与错误预算

可观测性的终点是**判断系统是否健康**，而健康需要一个量化定义。三个概念：

- **SLI（指标）**：实际测出来的比例，如「成功请求占比」「P99 延迟」。
- **SLO（目标）**：你承诺的水平，如「30 天内 99.9% 的请求成功」。
- **错误预算**：`1 - SLO`，即允许失败的那部分。99.9% 对应每月约 43 分钟不可用。

错误预算的价值在于把「能不能发版」变成一道算术题：预算还有剩，可以激进地上新功能；预算快用完，就暂停变更、优先补稳定性。这比「感觉最近有点不稳」要可执行得多。

```promql
# 30 天窗口内的可用性 SLI
sum(rate(http_requests_total{status!~"5.."}[30d]))
/
sum(rate(http_requests_total[30d]))
```

计算窗口别选太短：窗口越短，告警抖动越大。分页告警推荐用「多窗口、多燃烧率」策略——同时看 1 小时和 5 分钟两个窗口，短窗口负责快速响应，长窗口负责抑制噪声。

## 采样与成本

三者里成本最难控制的是日志和链路。几条能立刻见效的减量手段：

| 手段 | 作用 | 风险 |
|---|---|---|
| 日志按级别采样 | 高频 DEBUG 只留 0.1% | 排障时可能恰好没采到 |
| 链路尾部采样 | 保留全部错误和慢请求 | 需要 Collector 有足够缓冲 |
| 指标丢弃冷门 label | 降低时间序列数 | 丢失细分维度 |
| 历史数据降精度 | 1 分钟粒度降为 5 分钟 | 精细排障只能看近几天 |
| 去掉重复日志 | 同一异常在循环里打 1 万次 | 需要日志侧去重或限流 |

一个实际建议是**给每个团队设预算**：每月可观测性开销上限，超了就得自己优化。没有成本约束时，日志量每年翻倍是常态。

## 常见坑

- **把可观测性当成买工具**：接入 SDK 之前先定好字段规范和命名规范，否则数据一堆、问题依旧。
- **日志里打 JSON 但字段嵌套三层**：查询困难。保持扁平，字段名全小写加下划线。
- **无限制保留全量日志**：按天分层，热数据 7 天、冷数据 30 天，超出归档到对象存储。
- **告警只按阈值**：静态阈值在流量波动时误报不断，用同比、环比或 SLO 消耗速率更稳。

## 参考资料

- Google SRE Book：Monitoring Distributed Systems
- OpenTelemetry 官方文档：Concepts、Collector、Tail Sampling
- W3C Trace Context 规范
- Prometheus 官方文档：Metric and label naming、Histograms and summaries
