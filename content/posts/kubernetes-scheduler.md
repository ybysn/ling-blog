---
title: Kubernetes 调度器：过滤、打分与抢占
slug: kubernetes-scheduler
date: 2026-10-27
description: 拆解 kube-scheduler 的调度周期与扩展点，讲清过滤、打分、绑定的工程取舍与抢占机制的边界。
category: 云原生
tags: [Kubernetes, 调度, 云原生]
---

一个 Pod 落在某台看起来并不合适的节点上，通常不是调度器算错了，而是绑定那一刻它确实合适——调度是一次性决策，落位之后就不再重算。选节点这件事本身分两步：先用过滤砍掉不满足硬约束的节点，再给剩下的逐个打分，同分时随机取一个。这种设计换来了逻辑简单，也带来吞吐与确定性的代价；无解时的抢占更是边界明确，弄清它，才明白资源该怎么预留。

## 调度器到底做了什么

kube-scheduler 是一个纯粹的控制面组件：它 watch 所有 `spec.nodeName` 为空的 Pod，为每个 Pod 选出一个节点，然后通过向 API Server 写一个 Binding 对象来完成「落位」。它自己不创建容器，不拉镜像，也不和 kubelet 直接通信。真正把容器跑起来的是目标节点上的 kubelet。

这个分工决定了一件事：**调度是一次性决策，不是持续优化**。Pod 一旦绑定到节点，调度器就不再管它了。后面节点变忙、内存吃紧、CPU 争抢，调度器一概不知。所以「为什么我的 Pod 落在了一台看起来很差的节点上」这类问题，答案几乎总是「绑定那一刻它并不差」，而不是调度器算错了。

调度器的工作可以拆成两段：scheduling cycle（选节点）和 binding cycle（写回）。前者是串行的，同一时刻只处理一个 Pod；后者可以并发。这个设计让「选节点」这段逻辑保持简单，代价是吞吐量受限于串行部分——这也是为什么大规模集群里调度延迟会成为 Pending 的常见原因之一。

> 调度器只保证「绑定那一刻」约束成立。它不做运行时再平衡，也不为未来的 Pod 预留位置，除非你用 PriorityClass 和 preemption 显式表达这种意图。

## 调度周期与扩展点

调度框架（Scheduling Framework）把调度过程切成了若干扩展点，内置插件和外部插件（scheduler-plugins 项目、自定义调度器）都挂在这些点上：

| 扩展点 | 时机 | 典型插件 | 作用 |
|---|---|---|---|
| PreFilter | 过滤前 | NodeResourcesFit、InterPodAffinity | 预处理 Pod 需求，算出可复用数据 |
| Filter | 逐个节点 | TaintToleration、NodeAffinity、VolumeBinding | 剔除不满足硬约束的节点 |
| PostFilter | 无可行节点 | DefaultPreemption | 触发抢占，尝试驱逐低优先级 Pod |
| PreScore | 打分前 | PodTopologySpread | 预计算打分所需状态 |
| Score | 逐个节点 | NodeResourcesFit、NodeResourcesBalancedAllocation | 给可行节点打 0-100 分 |
| Reserve | 确定节点后 | VolumeBinding | 预占资源，失败会回滚 |
| Permit | 绑定前 | 自定义 | 等待外部条件或超时拒绝 |
| Bind | 最终 | DefaultBinder | 向 API Server 写 Binding |

Filter 阶段返回的是布尔值，只有全部插件都通过，节点才进入候选集合。Score 阶段是加权求和：每个插件给出 0 到 100 分，乘上插件权重再归一化，最后取总分最高的节点。如果多个节点同分，调度器会随机选一个——这一点常被忽略，它意味着**同分节点之间没有确定性**，同一份 YAML 在不同时间可能落到不同节点。

```bash
# 看调度器的决策日志（kubeadm 集群里它是静态 Pod）
kubectl -n kube-system get pods -l component=kube-scheduler
kubectl -n kube-system logs kube-scheduler-node1 --tail=200 | grep -i -E 'filter|score|chose'

# 直接问 Pod 为什么没被调度
kubectl describe pod web-6b7c9d8f4-2xk9l | sed -n '/Events/,$p'
kubectl get events --field-selector reason=FailedScheduling --sort-by=.lastTimestamp
```

## 过滤：先砍掉不可能的节点

过滤阶段的插件基本都是「硬约束」，任何一个不满足就直接淘汰。常见的有：

- `NodeUnschedulable`：节点被 `cordon` 后 `spec.unschedulable=true`，直接出局。
- `TaintToleration`：节点有污点而 Pod 没有对应 toleration。
- `NodeAffinity`：`nodeSelector` 和 `affinity.nodeAffinity` 里的 required 规则。
- `NodeResourcesFit`：按 `requests` 求和判断剩余可分配资源。注意它只看 requests，不看实际使用率。
- `VolumeBinding`：PVC 能否绑定、或已绑定的 PV 是否在某个节点所在的可用区。
- `PodTopologySpread`：`whenUnsatisfiable: DoNotSchedule` 时按拓扑域检查副本分布。
- `InterPodAffinity`：Pod 亲和/反亲和的 required 规则。

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: web
spec:
  nodeSelector:
    kubernetes.io/os: linux
  affinity:
    nodeAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        nodeSelectorTerms:
          - matchExpressions:
              - key: topology.kubernetes.io/zone
                operator: In
                values: ["zone-a", "zone-b"]
  tolerations:
    - key: dedicated
      operator: Equal
      value: batch
      effect: NoSchedule
  containers:
    - name: nginx
      image: nginx:1.27-alpine
      resources:
        requests:
          cpu: 500m
          memory: 256Mi
```

这里有个容易踩的点：`requiredDuringSchedulingIgnoredDuringExecution` 里的 IgnoredDuringExecution 表示节点标签在运行期变化不会驱逐 Pod。Kubernetes 至今没有实现 `RequiredDuringSchedulingRequiredDuringExecution`，所以**标签类约束只作用于调度瞬间**。

> 资源维度上，调度器只信 `requests`。不写 requests 的 Pod 会被当作零需求，可以无限塞进任意节点，然后被 limits 或节点真实容量掐死。生产集群应该用 LimitRange 兜底。

## 打分：在可行解里挑一个

所有节点都通过 Filter 之后，Score 阶段才开始起作用。内置的打分插件里最关键的是 `NodeResourcesFit`，它有三种策略：

| 策略 | 打分逻辑 | 适合什么场景 |
|---|---|---|
| LeastAllocated（默认） | 剩余比例越高分越高 | 通用集群，倾向打散 |
| MostAllocated | 已分配比例越高分越高 | 希望装箱、把空闲节点留出来关机 |
| RequestedToCapacityRatio | 按自定义函数给资源区间打分 | 有明确资源水位目标的专用集群 |

LeastAllocated 的直觉是「别把鸡蛋放一个篮子」，它带来的是打散和碎片化；MostAllocated 反过来追求高利用率，代价是碎片和更难调度的大 Pod。这是一组真实取舍，不是谁更先进。如果集群里有一批需要整核 CPU 的任务，MostAllocated 可能让节点都剩 3 个核、谁都不够用，反而制造 Pending。

`PodTopologySpread` 在打分阶段也会参与（`whenUnsatisfiable: ScheduleAnyway` 时），按拓扑域均衡副本。`NodeResourcesBalancedAllocation` 则惩罚 CPU 和内存比例失衡的节点。

集群很大时，逐个节点打分是不可接受的。调度器用 `percentageOfNodesToScore` 控制采样比例：v1.24 起该参数默认值为 0，表示由调度器按集群规模自适应决定，节点越多采样比例越低，但保证有最小采样数。副作用是**调度结果不再是全局最优**——只在一个采样窗口里找最优解。

```yaml
apiVersion: kubescheduler.config.k8s.io/v1
kind: KubeSchedulerConfiguration
percentageOfNodesToScore: 50
profiles:
  - schedulerName: default-scheduler
    plugins:
      score:
        enabled:
          - name: NodeResourcesFit
            weight: 3
        disabled:
          - name: NodeResourcesBalancedAllocation
```

上面这份配置里的 `kubescheduler.config.k8s.io/v1` 从 Kubernetes v1.25 起 GA（Stable），旧的 `v1beta3` 在 v1.26 被废弃、v1.29 移除。仍在用 v1beta3 的集群升级到 v1.29 之前必须先迁移配置文件，否则 kube-scheduler 起不来，新 Pod 全部 Pending。改配置后需要重启 kube-scheduler（kubeadm 集群里是改静态 Pod 的 manifest），重启期间调度会暂停。

## 抢占：没有可行节点时的退路

当 Filter 把节点全部淘汰，PostFilter 会跑。内置的 `DefaultPreemption` 做这几件事：找出一批低优先级 Pod 的候选组合，判断驱逐它们之后目标 Pod 能否被调度，选破坏最小的一组，然后删除那些 Pod。被抢占者的 `metadata.deletionTimestamp` 被设置，状态变成 Terminating，新 Pod 进入 Pending 并写入 `status.nominatedNodeName`。

优先级来自 PriorityClass：

```yaml
apiVersion: scheduling.k8s.io/v1
kind: PriorityClass
metadata:
  name: critical-api
value: 1000000
globalDefault: false
preemptionPolicy: PreemptLowerPriority
description: 核心在线服务，允许抢占低优先级工作负载
```

几个必须记住的边界条件：

- 抢占是 best-effort。调度器挑好受害者之后不会等它们真正退出，如果期间别的 Pod 抢走了空间，目标 Pod 会继续 Pending 并清空 nominatedNodeName，下轮重试。
- 抢占不会杀同等优先级的 Pod，也不会杀比目标优先级高的 Pod。
- PodDisruptionBudget 在抢占里只是尽量遵守，不是硬阻断。抢占的判断顺序是「尽量少破坏 PDB」，而非「破坏 PDB 就放弃」。
- 被抢占的 Pod 如果是 Deployment 管理的，会被重建，然后可能又被抢占回来，形成抖动。给不同业务分层的 PriorityClass，比给所有服务开抢占更安全。
- 抢占不适用于 DaemonSet 管理的 Pod（调度器有特殊处理），但它们的 requests 依然占资源。

## 工程取舍与常见坑

**先看事件再改 YAML**。`kubectl describe pod` 的 Events 已经把失败原因写得很清楚：`0/5 nodes are available: 3 Insufficient cpu, 2 node(s) didn't match Pod's node affinity`。按这个字符串反推是哪类约束不满足，比读调度器日志快得多。

**requests 定得太离谱是最常见的「调度失败」根因**。给 100m 的 requests 配 4 核 limits，节点会过度装箱然后全线节流；给 4 核的 requests 配 100m 的 limits，则会出现大量 Pending。requests 应该接近真实峰值，limits 留 20%-50% 余量。

**拓扑分布不要和反亲和混用**。`podAntiAffinity` 的 required 版本在节点数少于副本数时会直接无解；`topologySpreadConstraints` 配 `maxSkew: 1` 和 `DoNotSchedule` 更可控，但同样要求拓扑域数量足够。

**自定义调度器慎用**。多调度器并存时，每个 Pod 用 `spec.schedulerName` 指定。调度器之间看不到对方的缓存，容易对同一批节点重复决策，造成超卖。需要 GPU 拓扑、批任务共调度（coscheduling）这类能力时，优先用 scheduler-plugins 里的插件，而不是写一个全新调度器。

**`cordon` 和 `drain` 不是一回事**。`kubectl cordon node1` 只把节点标记为不可调度，存量 Pod 照常运行；`kubectl drain node1 --ignore-daemonsets --delete-emptydir-data` 会逐个驱逐 Pod，靠 PDB 保护可用性。维护节点前先 cordon，观察没有新 Pod 落进来再 drain，中间留出观察窗口。

## 参考资料

- Kubernetes 官方文档：Scheduling, Preemption and Eviction（kubernetes.io/docs/concepts/scheduling-eviction/）
- Kubernetes 官方文档：Scheduler Configuration 与 Scheduling Framework
- Kubernetes 源码 `pkg/scheduler/framework/plugins/`（v1.29 分支）
- 《Kubernetes 源码剖析》，郑东旭
