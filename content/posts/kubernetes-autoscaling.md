---
title: K8s 自动伸缩：HPA、VPA 与 Cluster Autoscaler
slug: kubernetes-autoscaling
date: 2026-10-18
description: 三个伸缩维度如何分工，HPA 的指标计算与 VPA 的原地更新限制，以及节点扩容带来的延迟取舍。
category: 云原生
tags: [Kubernetes, 自动伸缩, HPA]
---

流量突然涨上来，服务总要慢上一段时间才跟上，这段延迟不是某个组件的锅，而是三条伸缩链路串起来的结果：副本数按指标算、单个 Pod 要多少资源靠历史数据调、节点不够时再向云上要机器，每一环都各自计时。三者管的维度不同，触发依据与生效速度也各不相同，混着理解就会以为开个开关就能省成本。想避免扩了又缩的抖动，得先弄清指标怎么算、资源请求为什么要写准。

## 三个维度，别搞混

自动伸缩在 Kubernetes 里是三层独立机制，各管一段：

| 机制 | 调整什么 | 触发依据 | 生效延迟 | 谁提供 |
|---|---|---|---|---|
| HPA | Pod 副本数 | CPU/内存/自定义指标 | 秒到分钟 | 内置（autoscaling/v2） |
| VPA | Pod 的 requests/limits | 历史资源使用 | 分钟（需重建 Pod） | 独立组件 |
| Cluster Autoscaler | 节点数 | 有 Pod 无法调度 | 分钟级 | 独立组件（或 Karpenter） |
| KEDA | 副本数（事件驱动） | 队列长度、消息数等 | 秒到分钟 | 独立组件，与 HPA 协作 |

它们的联动关系是：HPA 加副本 → 集群没资源 → Pod Pending → Cluster Autoscaler 加节点。这个链路每一段都有延迟，加起来就是「流量突增时服务先慢一分钟」的原因。

> 自动伸缩不是「开个开关就省成本」。它需要指标、需要 requests、需要节点可扩，三者缺一个，链条就断。生产上最常见的失败模式不是扩不起来，而是扩起来了又缩回去，形成抖动。

## HPA：算法与它的前提

HPA 的控制器每 15 秒跑一次（`--horizontal-pod-autoscaler-sync-period` 默认 15s），核心公式是：

```text
期望副本数 = ceil( 当前副本数 × 当前指标值 / 目标指标值 )
```

`autoscaling/v2` 的配置：

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: api
  namespace: prod
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: api
  minReplicas: 3
  maxReplicas: 30
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
  behavior:
    scaleUp:
      stabilizationWindowSeconds: 30
      policies:
        - type: Percent
          value: 100
          periodSeconds: 60
    scaleDown:
      stabilizationWindowSeconds: 300
      policies:
        - type: Percent
          value: 50
          periodSeconds: 60
```

几个必须理解的点：

**利用率是相对 requests 算的**。`averageUtilization: 70` 的含义是「所有 Pod 的实际 CPU 使用量平均值 / requests 平均值 = 70%」。没有 requests 的 Pod，HPA 会报 `<unknown>` 并停止伸缩。所以 HPA 与 requests 是绑定关系，不是可选项。

**15% 容忍度**。当前值与目标值差距在 10%（`--horizontal-pod-autoscaler-tolerance` 默认 0.1）以内时，HPA 不做动作。这是防抖动的设计，也意味着「70% 目标」实际会在 63% 到 77% 之间波动。

**`behavior` 从 v1.18 起可用**，`stabilizationWindowSeconds` 是最有效的一把刀：缩容窗口 300 秒表示「过去 5 分钟内建议的最大副本数」才是最终决策，避免流量抖动导致反复缩容。默认缩容窗口是 300 秒、扩容窗口是 0 秒，这个不对称是有意的——扩容要快，缩容要稳。

**多指标取最大值**。同时配了 CPU 和自定义指标时，HPA 分别算出期望副本数，取其中最大的。所以多加一个指标不会「平均掉」另一个指标的压力。

**`metrics-server` 是前提**。`Resource` 类型的指标来自 metrics-server（`kubectl top pod` 同样依赖它）。它只保留最近很短时间的数据，且不持久化。版本上，metrics-server v0.6.x 只支持到 Kubernetes v1.24，v0.7.x 起支持 v1.24+，当前主线是 v0.9.x（对应 Kubernetes v1.30 之后）；用之前对照官方 README 的兼容矩阵，版本错配的典型症状是 API 注册失败、HPA 显示 `<unknown>`。

> HPA 的伸缩依据是「相对于 requests 的利用率」，这个设计让伸缩策略与机器的绝对规格解耦，但也把 requests 的准确性变成了前置条件。requests 写错，HPA 的每一次决策都建立在错误的分母上。

自定义指标走的是另一条链路：Prometheus → Prometheus Adapter → 注册成 `custom.metrics.k8s.io` API → HPA 查询。这条链上任何一段的标签或名字对不上，HPA 就会显示 `unable to get external metric`。

## VPA：requests 的自动调整

VPA 由三个组件构成：`recommender` 计算推荐值，`updater` 决定哪些 Pod 需要更新，`admission-controller` 在新 Pod 创建时写入推荐值。它有三种更新模式：

| 模式 | 行为 | 是否需要重启 Pod |
|---|---|---|
| Off | 只给推荐值，不改 Pod | 否 |
| Initial | 只在 Pod 创建时设值 | 否 |
| Auto（Recreate） | 运行中调整，通过重建 Pod 实现 | 是 |

VPA 的 `Auto` 模式需要重建 Pod，这在生产上是个真实的代价——重建意味着连接中断。所以常见做法是先用 `Off` 模式收集推荐值，观察几周后再把 requests 手工写进 Deployment。

```yaml
apiVersion: autoscaling.k8s.io/v1
kind: VerticalPodAutoscaler
metadata:
  name: api-vpa
  namespace: prod
spec:
  targetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: api
  updatePolicy:
    updateMode: "Off"
```

**HPA 与 VPA 不要同时基于 CPU/内存工作**。HPA 依据「使用量 / requests」扩容，VPA 又在改 requests，两者互相追逐：VPA 提高 requests → 利用率下降 → HPA 缩容 → 单 Pod 压力上升 → VPA 再调。规范做法是 HPA 用自定义指标（QPS、队列长度），VPA 管 CPU/内存的 requests。如果必须同时用，把 VPA 设为 `Off` 只做推荐。

## Cluster Autoscaler：节点层的伸缩

Cluster Autoscaler（CA）的逻辑是：发现有 Pod 因为资源不足无法调度 → 找一个能容纳这些 Pod 的节点组 → 把该组的期望节点数加一。缩容方向相反：某节点上所有 Pod 的 requests 之和低于阈值（默认 50%）、且这些 Pod 都能挪到别的节点 → 驱逐并删除节点。

```yaml
# cluster-autoscaler 的关键参数（以 Deployment 的 args 传入）
# --node-group-auto-discovery=asg:tag=k8s.io/cluster-autoscaler/enabled
# --scale-down-utilization-threshold=0.5
# --scale-down-unneeded-time=10m
# --skip-nodes-with-local-storage=true
# --expander=least-waste
```

`expander` 决定「扩哪个节点组」，可选 `random`、`most-pods`、`least-waste`、`priority`、`price`。云上按成本优化时用 `least-waste` 或 `price`，但要注意 `price` 需要节点组上有准确的成本标签。

CA 的延迟值得量化：检测 Pending（约 10 秒到 1 分钟）→ 调云 API 扩容（1 到 3 分钟）→ 节点注册（30 秒）→ 拉镜像启动（30 秒到数分钟）。**总延迟常在 3 到 5 分钟**。这意味着流量突增时，自动扩容救不了前几分钟，必须有 HPA 的 `minReplicas` 或预留缓冲。

几个硬约束：

- CA 不会把 Pod 驱逐到「刚好放得下」的节点，缩容时会检查 PDB、`kube-system` 下的 Pod、有本地存储的 Pod（`--skip-nodes-with-local-storage`）。
- **没有 requests 的 Pod 让 CA 完全无法决策**。CA 模拟调度只看 requests，没有它，节点永远「看起来空着」，会被缩容，然后 Pod 又被驱逐重建。
- 云厂商的节点组上限（ASG 的 max size、节点配额）会静默阻止扩容，`kubectl describe` 看不到，只能看 CA 的日志和云上的配额。
- Karpenter 是 AWS 上的替代方案，按 Pod 的实际需求直接选实例类型，绕开了「节点组预定义实例类型」的限制，扩缩容更快、装箱更紧。代价是它绑定 AWS，且需要额外的 CRD。

## 常见坑

**`<unknown>` 指标**。HPA 显示 `cpu: <unknown>/70%`，排查顺序是：`kubectl top pod` 能不能出数 → metrics-server 是否 Running → Pod 有没有 requests → HPA 的 `scaleTargetRef` 名字对不对（改过 Deployment 名字但没改 HPA 是最常见的）。还有一类是刚创建、metrics-server 还没采到，等一两个周期就好。

**扩容了但没变快**。HPA 加到 20 副本，服务 P99 不降。原因通常是瓶颈不在被扩的那个维度：数据库连接池满了、下游限流了、或者单副本就有全局锁。HPA 扩的是「可并行的那部分」，需要先用指标确认瓶颈在哪。

**缩容导致冷启动超时**。缩容时被删的 Pod 如果正在处理长连接或长任务，会中断。用 `terminationGracePeriodSeconds` 配合 `preStop` 的 `sleep` 做优雅摘流：

```yaml
lifecycle:
  preStop:
    exec:
      command: ["sh", "-c", "sleep 10"]
terminationGracePeriodSeconds: 60
```

`preStop` 的 sleep 是给 kube-proxy 摘除端点留时间，这 10 秒不是浪费。没有它，Pod 收到 SIGTERM 时 Service 还在往里转发，用户会看到零星的连接重置。

**CA 反复加节点又删节点**。典型原因是 Pod 的 requests 与实际用量差太多：CA 按 requests 判断节点「利用率不足」而缩容，Pod 挪到别处后 requests 又把新节点撑满，来回震荡。调大 `--scale-down-unneeded-time`（默认 10 分钟）和 `--scale-down-utilization-threshold` 能缓解，根治还是把 requests 校准。

**PodDisruptionBudget 会阻止缩容**。如果 `minAvailable` 设成与 `replicas` 相等，CA 永远无法驱逐任何 Pod，节点就删不掉。PDB 要留出至少一个副本的余量。

**不要给 StatefulSet 直接套 HPA**。扩容会触发新 PVC 的创建和初始数据同步，缩容又不会删 PVC，副本数上上下下会留下一堆孤儿卷。有状态服务的扩缩容通常需要额外的人工流程或 operator 支持。

## 参考资料

- Kubernetes 官方文档：Horizontal Pod Autoscaling、Vertical Pod Autoscaling、Autoscaling 算法细节
- Kubernetes 官方文档：Cluster Autoscaler 与 Node Autoscaling 概念
- autoscaler GitHub 仓库：FAQ（扩容延迟、缩容条件、常见失败原因）
- Karpenter 官方文档：Provisioner 与实例选择策略
