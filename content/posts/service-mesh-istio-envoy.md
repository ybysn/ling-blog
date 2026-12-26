---
title: Istio 与 Envoy：数据面与控制面
slug: service-mesh-istio-envoy
date: 2026-10-23
description: 从 Envoy 的代理模型讲到 Istio 的控制面下发链路，说清服务网格真正解决什么问题，以及它引入的成本。
category: 云原生
tags: [Istio, Envoy, 服务网格]
---

记住四个词就够入门 Envoy：Listener、Filter Chain、Cluster、Route。它们层层嵌套，xDS 协议族更新的正是这四类对象。文章沿着代理结构一路走到 Istiod 的下发链路，看流量治理规则在实际项目里怎么写、mTLS 证书如何签发与轮换，也把好处背后的延迟、内存与排障复杂度算清楚——三五个服务、只用一种语言时，用一个库往往更划算。

## 服务网格在解决什么

微服务把「一次远程调用」变成了到处都是的事：超时、重试、熔断、灰度、双向 TLS、链路追踪。如果每个语言、每个团队都自己实现一遍，结果一定是行为不一致，且没人能说清线上到底有几次重试。

服务网格的做法是把这些能力从业务代码里挪出来，放到**每个 Pod 旁边的代理**里。业务进程只连本机代理，代理之间建立连接，流量治理规则由控制面统一下发。

这个决定带来两个后果，都值得提前认清：

- 应用代码变得干净，治理逻辑对语言无关。
- 引入了一跳额外的网络与一个必须长期运行的组件，延迟、内存、排障复杂度都上升。

> 服务网格不是免费的。它把「代码里的复杂度」换成了「基础设施的复杂度」。如果只有三五个服务、且只用一种语言，用一个库来做超时和重试通常比上网格更划算。

## 数据面：Envoy 的结构

Envoy 是一个四层七层代理，其配置模型是分层的，理解这四个词就理解了 Envoy：

| 概念 | 含义 | 对应什么 |
|---|---|---|
| Listener | 监听地址与端口 | 「在哪收包」 |
| Filter Chain | 监听器上的一串过滤器 | 「收到包后依次做什么」（TLS、HTTP 编解码、RBAC） |
| Cluster | 一组上游端点 | 「转发给谁」 |
| Route | 匹配规则到 Cluster 的映射 | 「哪个路径转给哪个集群」 |

这四层是嵌套关系：Listener 里有 Filter Chain，HTTP 过滤器里有 Route 配置，Route 指向 Cluster，Cluster 里有 Endpoint。Envoy 的 xDS 协议族就是围绕这四类对象的动态更新展开的：LDS 更新 Listener，RDS 更新 Route，CDS 更新 Cluster，EDS 更新 Endpoint。

Envoy 的核心优势有三条：**热重启**（配置变更不丢连接）、**C++ 写成的低延迟数据面**、以及**可观测性内置**（统计、访问日志、分布式追踪都在过滤链里）。代价是配置模型复杂，手写配置几乎不可行，所以它必须配一个控制面。

Istio 的 sidecar 容器就是 Envoy，它通过 iptables 规则把 Pod 的进出流量劫持到 Envoy 的监听端口上。具体做法是 `istio-init` 容器（1.15 之后改为 `istio-cni` 插件，避免特权容器）写入 `ISTIO_REDIRECT` 链，把出向流量重定向到 15001 端口，入向重定向到 15006 端口。

## 控制面：Istiod 做什么

Istio 1.5 之后，原先分散的 Pilot、Citadel、Galley、Mixer 合并成了单个 `istiod` 进程。它承担四件事：

- **服务发现**：watch Kubernetes 的 Service、Pod、EndpointSlice，转成 Envoy 的 Cluster 和 Endpoint 配置。
- **配置分发**：watch Istio 的 CRD（VirtualService、DestinationRule、Gateway 等），编译成 xDS 推给 sidecar。
- **证书签发**：内置 CA，给每个工作负载签发 SVID 证书，用于 mTLS。
- **准入控制**：通过 admission webhook 在 Pod 创建时注入 sidecar。

这里的关键工程点是**全量推送问题**。任何一个 VirtualService 改动都会导致所有相关 sidecar 重算配置，配置越大，xDS 推送和 Envoy 的 ACK 越慢。Istio 用 `Sidecar` 资源做范围收敛：

```yaml
apiVersion: networking.istio.io/v1beta1
kind: Sidecar
metadata:
  name: api-scope
  namespace: prod
spec:
  workloadSelector:
    labels:
      app: api
  egress:
    - hosts:
        - "./*"
        - "istio-system/*"
```

这份配置表示 `app: api` 的 sidecar 只关心本命名空间和 `istio-system` 的服务，其他命名空间的端点不会下发到它。大集群里每个服务都能看到全集群端点时，单个 sidecar 的配置可能达到几 MB，内存和推送耗时都不可接受。**`Sidecar` 资源是大规模部署下最有效的一把刀**，代价是跨命名空间调用要显式加进 `hosts`，否则会 404。

## 流量治理的实际写法

VirtualService 描述「怎么路由」，DestinationRule 描述「到目标的连接策略」：

```yaml
apiVersion: networking.istio.io/v1beta1
kind: VirtualService
metadata:
  name: web
  namespace: prod
spec:
  hosts:
    - web.prod.svc.cluster.local
  http:
    - match:
        - headers:
            x-canary:
              exact: "true"
      route:
        - destination:
            host: web.prod.svc.cluster.local
            subset: v2
    - route:
        - destination:
            host: web.prod.svc.cluster.local
            subset: v1
          weight: 90
        - destination:
            host: web.prod.svc.cluster.local
            subset: v2
          weight: 10
      retries:
        attempts: 3
        perTryTimeout: 2s
        retryOn: connect-failure,refused-stream,503
      timeout: 10s
---
apiVersion: networking.istio.io/v1beta1
kind: DestinationRule
metadata:
  name: web
  namespace: prod
spec:
  host: web.prod.svc.cluster.local
  trafficPolicy:
    connectionPool:
      http:
        http2MaxRequests: 200
    outlierDetection:
      consecutive5xxErrors: 5
      interval: 30s
      baseEjectionTime: 60s
  subsets:
    - name: v1
      labels:
        version: v1
    - name: v2
      labels:
        version: v2
```

`subsets` 通过 Pod label 划分版本，`VirtualService` 里的 `weight` 做流量切分。这是金丝雀发布最常用的写法：10% 流量给 v2，观察错误率和延迟，再逐步调整权重。

这里有两个常见误区。**重试是放大故障的**：一个请求失败重试 3 次，后端过载时会把压力放大 4 倍。上层的 `timeout` 必须小于下层，否则重试的请求还在飞，上层已经超时，代理之间会产生「重试风暴」。**`outlierDetection` 的驱逐是有副作用的**：被驱逐的实例在 `baseEjectionTime` 内不接流量，如果集群里只有两个实例，驱逐一个就等于砍掉一半容量。

> 治理规则写在 Istio CRD 里，但生效位置在 Envoy 里。规则没生效时，先确认 sidecar 是否拿到了这份配置，再怀疑规则写错。`istioctl proxy-config` 比读 YAML 有用得多。

## mTLS 与证书

Istio 默认开启 STRICT mTLS 后，所有网格内流量双向认证。工作负载拿到的是 SPIFFE 格式的身份（`spiffe://cluster.local/ns/prod/sa/web`），证书由 istiod 签发，默认有效期由 `WORKLOAD_CERT_TTL` 控制，Issuer 组件会自动轮换。

```yaml
apiVersion: security.istio.io/v1beta1
kind: PeerAuthentication
metadata:
  name: default
  namespace: prod
spec:
  mtls:
    mode: STRICT
---
apiVersion: security.istio.io/v1beta1
kind: AuthorizationPolicy
metadata:
  name: api-allow-web
  namespace: prod
spec:
  selector:
    matchLabels:
      app: api
  action: ALLOW
  rules:
    - from:
        - source:
            principals: ["cluster.local/ns/prod/sa/web"]
      to:
        - operation:
            methods: ["GET", "POST"]
            paths: ["/v1/*"]
```

`AuthorizationPolicy` 的默认行为是：一旦某个工作负载被任何一条 ALLOW 策略选中，其余流量全部拒绝。这和 NetworkPolicy 的语义一致，需要适应一下。`principals` 用的是 SPIFFE 身份，不是 IP，所以能表达「只允许 web 这个 ServiceAccount 调用」这种粒度。

一个真实的坑：**开启 STRICT mTLS 后，非网格的客户端连不上**。如果某个 Job 没注入 sidecar、或者有集群外的客户端访问，会直接收到连接被拒。解法是给这类 Pod 关掉注入（`sidecar.istio.io/inject: "false"`）并把策略设为 `PERMISSIVE`，或者让它们也进网格。`PERMISSIVE` 模式接受明文和 mTLS 两种，迁移期用它是标准做法，但别长期留着。

## 工程取舍与常见坑

**注入方式要统一**。Istio 有两种注入：命名空间标签 `istio-injection: enabled` 的自动注入，以及 1.9 之后推荐的 `istio.io/rev` 版本化注入（配合 `istioctl tag set`）。混用会出问题——同一个 Pod 可能被两个版本的 webhook 同时注入，或者都没注入。升级 Istio 时用 revision 可以做到先装新控制面、逐个命名空间切换，实现灰度升级。

**资源开销要算清楚**。sidecar 的默认 requests 是 100m CPU / 128Mi 内存。一个 200 Pod 的集群，仅 sidecar 就吃掉 20 核和 25Gi 内存。生产上应该按实际用量调整 `proxy.istio.io/config` 里的 `concurrency`（Envoy 工作线程数），默认值是按节点核数算的，在 64 核节点上会开 64 个线程，内存翻倍。

**`istioctl` 比 `kubectl` 好用**。`istioctl analyze` 能在 apply 前发现配置冲突；`istioctl proxy-config routes <pod>` 能直接看 Envoy 实际加载的路由；`istioctl x describe pod <pod>` 会告诉你这个 Pod 到底匹配了哪些策略。

```bash
istioctl analyze -n prod
istioctl proxy-status
istioctl proxy-config cluster deploy/web -n prod --fqdn web.prod.svc.cluster.local
istioctl x describe pod web-6b7c9d8f4-2xk9l -n prod
istioctl verify-install
```

`istioctl proxy-status` 里如果某个 sidecar 的 `CDS`、`LDS` 后面标着 `STALE`，说明配置没有同步，通常是 istiod 到 sidecar 的 15012 端口不通，或者该 sidecar 被 `Sidecar` 资源限制在了别的范围。

**iptables 劫持与 `hostNetwork` 冲突**。`hostNetwork: true` 的 Pod 不经过 sidecar 劫持，但它的 sidecar 依然会被注入并尝试写规则，导致流量路径混乱。这类 Pod 应该显式关掉注入。

**Ambient 模式是新的选择**。Istio 从 1.22 起提供 ambient 模式（`ztunnel` 做四层、`waypoint` 做七层），不再需要每个 Pod 一个 sidecar，改在节点级别处理 mTLS。它显著降低了资源开销和注入带来的重启成本，但功能覆盖度与 sidecar 模式仍有差距，生产采用前要确认需要的七层能力（重试、灰度）是否都支持。

## 参考资料

- Istio 官方文档：Architecture、Traffic Management、Security（istio.io/latest/docs/）
- Envoy 官方文档：Architecture overview、xDS 协议族（envoyproxy.io/docs）
- Istio 官方博客：Introducing Ambient Mesh（2022-09）
- Istio 官方文档：Sidecar 资源与配置范围收敛
