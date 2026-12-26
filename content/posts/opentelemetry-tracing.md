---
title: OpenTelemetry：链路与指标的统一
slug: opentelemetry-tracing
date: 2026-10-21
description: 讲清 OpenTelemetry 的接口、开发包与收集器三层结构，以及链路与指标如何在语义上对齐并控制采样成本。
category: 云原生
tags: [OpenTelemetry, 追踪, 可观测]
---

「这套体系到底是什么」这个问题本身就容易答歪：它既不是 SDK，也不只是一个收集器，而是规范、开发包与 Collector 三层叠在一起。把这三层分开之后，埋点该写在哪、库该不该依赖具体实现，都有了明确答案。这篇接着看 Span 树如何组织、上下文怎样跨进程传递，然后讨论采样为何属于成本决策，以及链路与指标在语义上如何对齐。

## 先分清三件事

OpenTelemetry 的项目范围经常被误读。它包含三个层面，混在一起谈就会很混乱：

| 层面 | 是什么 | 谁来实现 |
|---|---|---|
| 规范与语义约定 | 数据模型、属性命名、协议（OTLP） | 社区制定，不写代码 |
| API 与 SDK | 埋点接口与实现 | 各语言独立仓库 |
| Collector | 接收、处理、导出遥测数据的进程 | 独立的 Go 程序 |

**API 与 SDK 分离**是这个项目的关键设计。业务代码只依赖 API，SDK 由应用启动时装配。好处是库作者可以放心在库里埋点——如果宿主没装配 SDK，API 就是空操作，不引入依赖；如果装配了，埋点自动生效。这个约定解决了 OpenTracing 时代的痛点：库要不要依赖具体追踪实现。

> 埋点应该写在库和框架里，而不是业务代码里。业务代码里手写几百个 span，最后一定是覆盖不全、命名不统一、还被重构删掉。HTTP 客户端、数据库驱动、消息队列的 instrumentation 才是主要来源。

## 数据模型：Trace、Span 与 Context

一个 Trace 是一棵 Span 树。每个 Span 有 `traceId`（全局唯一）、`spanId`、`parentSpanId`、起止时间、一组属性（attribute）、事件（event）和状态（status）。`parentSpanId` 为空的是根 Span。

Context 传播是分布式追踪能成立的前提。跨进程时，`traceId` 和 `parentSpanId` 需要跟着请求走。标准做法是 W3C Trace Context：HTTP 头 `traceparent` 的值是 `00-<trace-id>-<parent-id>-<flags>`，四段分别表示版本、追踪 ID、父 Span ID、标志位（`01` 表示采样）。

```yaml
# Collector 的配置：接收 OTLP，转成 Prometheus 与 Jaeger 两种后端
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317
      http:
        endpoint: 0.0.0.0:4318

processors:
  batch:
    timeout: 5s
    send_batch_size: 1024
  memory_limiter:
    check_interval: 1s
    limit_mib: 1024
    spike_limit_mib: 256
  tail_sampling:
    decision_wait: 10s
    policies:
      - name: errors
        type: status_code
        status_code: { status_codes: [ERROR] }
      - name: slow
        type: latency
        latency: { threshold_ms: 500 }
      - name: baseline
        type: probabilistic
        probabilistic: { sampling_percentage: 5 }

exporters:
  otlp/jaeger:
    endpoint: jaeger-collector:4317
    tls:
      insecure: true
  prometheus:
    endpoint: 0.0.0.0:8889

service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [memory_limiter, tail_sampling, batch]
      exporters: [otlp/jaeger]
    metrics:
      receivers: [otlp]
      processors: [memory_limiter, batch]
      exporters: [prometheus]
```

这份配置的结构值得记住：`receivers` 决定怎么进，`processors` 做中间处理，`exporters` 决定怎么出，`service.pipelines` 把三者按信号类型（traces/metrics/logs）串起来。**同一个组件可以出现在多条 pipeline 里**，这是 Collector 复用的基础。`memory_limiter` 必须放在 processor 链的第一位，否则内存打满前它来不及生效。

`tail_sampling` 是 Collector 相比客户端采样最有价值的能力：它等一个 Trace 的所有 Span 都到齐（`decision_wait` 之后）再决定是否保留。这样「保留所有错误链路 + 5% 基线」这种策略才成立。客户端 head sampling 只能按概率丢，错误链路可能在第一个 Span 就被丢掉了。

## 采样：不是配置项，而是成本决策

后端存储成本与 Span 数量线性相关。一个每秒 5000 请求、每请求 20 个 Span 的服务，一天产生 86 亿 Span。这个量级下采样不是可选项。

三种常见策略的取舍：

- **head sampling（客户端按比例）**：实现简单、无额外延迟。缺点是无法预知链路最终是否失败。
- **tail sampling（后端决定）**：能保证错误与慢链路完整，代价是需要在 Collector 里缓存一段时间（`decision_wait`）的 Span，内存开销与流量成正比，且多 Collector 实例需要按 `traceId` 做负载均衡，否则同一个 Trace 的 Span 散在不同实例上，采样决策会错。
- **优先级采样**：给关键接口（支付、下单）设更高采样率，非关键接口设低。这需要在 SDK 里按属性动态调整，容易做错。

tail sampling 的负载均衡问题常被忽略。Collector 的 `loadbalancing` exporter 按 `traceId` 的前几位做路由，保证同一 Trace 到同一个后端实例。用普通 Service 做四层负载均衡，tail sampling 会退化成「每个实例各采各的」，错误链路大量丢失。

## 埋点与上下文注入

以 Go SDK 为例（`go.opentelemetry.io/otel` v1.24 左右），最小可用装配是这样的：

```text
// 简化的初始化流程，非完整可编译代码
// 1. 创建 exporter（OTLP gRPC）
// 2. 创建 TracerProvider，挂上 BatchSpanProcessor
// 3. 设置全局 TracerProvider 与 Propagator（W3C TraceContext + Baggage）
// 4. defer 时 Shutdown，否则缓冲区里的 Span 会丢
```

第 4 步是最常见的丢数据原因：**进程退出前没有 `Shutdown`，BatchSpanProcessor 里的 Span 不会导出**。短生命周期任务（Job、CLI、Serverless 函数）必须显式 flush，否则永远查不到链路。

跨进程传播需要服务端与客户端都装上 propagator。HTTP 侧通常由 `otelhttp` 中间件完成：入站提取 `traceparent`，出站注入。数据库驱动、gRPC、Kafka 客户端也都有对应的 instrumentation。**混用不同语言的组件时，传播格式必须统一成 W3C TraceContext**，B3（Zipkin）和 W3C 不兼容，只装了一半就会断链。

语义约定（Semantic Conventions）规定了属性名，比如 HTTP 相关是 `http.request.method`、`http.response.status_code`、`url.path`。这些名字在 2023 年从 `http.method` 改成了 `http.request.method`，SDK 版本不同会导致属性名不一致，查询时按 `http.method` 过滤会查不到。**升级 SDK 前先确认语义约定版本**，这比 API 兼容性更容易造成查询失效。

## Trace 与 Metric 的对齐

OpenTelemetry 的目标是让三种信号共用一套资源（Resource）与属性，从而能互相跳转。落地上有三条路径：

| 方式 | 机制 | 适用 |
|---|---|---|
| Exemplar | Metric 样本上附带一条 traceId，点击指标能跳到具体链路 | Histogram、Counter 均支持 |
| Span Metrics | 从 Span 派生指标（RPS、P99、错误率） | 不想在应用里重复埋点 |
| 资源属性对齐 | 用 `service.name`、`k8s.pod.name` 等资源属性关联 | 所有信号的公共维度 |

Exemplar 是最直接的一种：Prometheus 的样本结构里有一个可选字段存 exemplar，Grafana 里点开曲线上的点就能跳到 Jaeger。开启它需要在 SDK 里配置 `WithExemplarFilter`，Collector 侧 `prometheus` exporter 也要开启 `enable_open_metrics`（或使用 `prometheusremotewrite` exporter）。这条链路依赖的组件多，任一环节没开就静默失效，值得单独做一次端到端验证。

Span Metrics 的做法是在 Collector 里用 `spanmetrics` connector 从 Span 生成指标。它解决的问题是「只有埋点的服务也想有 RED 指标」。代价是指标标签由 Span 属性派生，如果 Span 属性里有高基数维度，会直接生成高基数指标——这是把追踪的基数问题搬到了监控里，需要在 connector 里显式过滤。

`service.name` 是资源里最重要的属性，没有它，后端无法把数据归到某个服务。默认值是 `unknown_service:<binary>`，必须在 SDK 初始化时显式设置。Kubernetes 场景下还要补 `k8s.namespace.name`、`k8s.pod.name`、`k8s.deployment.name`，用 `OTEL_RESOURCE_ATTRIBUTES` 环境变量注入即可，Operator 也可以自动注入。

> 资源属性的价值在「跨信号关联」。同一个 `service.name`、同一个 `k8s.pod.name` 让指标、链路、日志能互相对上号。如果每个信号的属性命名不一致，三者就只能靠时间戳硬拼，那和不做统一没什么区别。

## 常见坑

**采样率与告警指标不一致**。用采样的 Trace 去算 RPS 一定偏低，因为被采掉的请求不在里面。指标应该走独立的 metrics pipeline（不采样），Trace 只用于定位。这是可观测性里最本质的一条：**指标要全量，链路可采样**。

**Baggage 不是属性**。Baggage 会随请求传播到下游，但不会自动变成 Span 属性。想把租户 ID 带到所有下游，要么用 Baggage 加一个自动注入的 processor，要么在每个埋点处显式设置。Baggage 有大小限制（通常几 KB），塞大对象会被中间代理截断。

**Span 数量比请求数多得多**。一个数据库查询、一次缓存访问都是一个 Span。批量任务里给每条记录建 Span 会让 Span 数爆炸，正确做法是一个批次一个 Span，把记录数放在属性里。

**Collector 单点**。Collector 默认没有高可用。生产上要么每个节点一个 agent（DaemonSet）加一个 gateway 层，要么直接用 Operator 部署。gateway 层需要自己解决副本数与 `memory_limiter` 配置，`limit_mib` 应该设为容器 limit 的 80% 左右。

**日志与追踪的关联靠 `trace_id` 字段**。OpenTelemetry 的日志信号在 2024 年才稳定，很多项目的日志还走旧格式。要在日志里打 `trace_id`，最省事的做法是在日志框架里注入当前 Span 的 `traceId`，别指望后端自动关联。

## 参考资料

- OpenTelemetry 官方文档：Concepts、Specification、Collector 配置（opentelemetry.io/docs/）
- OpenTelemetry 语义约定：HTTP、Resource（v1.25+ 的属性重命名）
- OpenTelemetry Collector Contrib：tail_sampling、spanmetrics connector
- W3C Recommendation：Trace Context（2021-11）
