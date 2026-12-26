---
title: K8s 网络与 CNI 模型
slug: kubernetes-network-cni
date: 2026-10-26
description: 从 Kubernetes 的四条网络约束讲起，拆解 CNI 插件接口、Overlay 与路由两种实现路线，以及排障的切入点。
category: 云原生
tags: [Kubernetes, CNI, 网络]
---

关于容器网络，这套编排系统只提了四条要求，却几乎逼出了所有实现方式：任意两个 Pod 不经过地址转换就能互访，节点上的进程也能直接连 Pod，地址在集群内唯一，Pod 看到的自己就是别人看到的。要让集群从容器视角看像一个扁平的大二层网络，必须有插件把它做成真的。CNI 常被误当成常驻服务，其实它只是容器运行时在创建沙箱那一刻调用一次的可执行文件，执行完就退出；至于 Service 为什么与它分属两套机制，则是排障时最该先分清的一点。

## 四条硬约束

Kubernetes 对网络模型的要求只有四句话，但几乎决定了所有实现方式：

| 约束 | 含义 | 违背后的表现 |
|---|---|---|
| Pod 之间直连 | 任意两个 Pod 可以不经过 NAT 互相访问 | 服务间调用超时、需要额外的网关代理 |
| 节点与 Pod 直连 | 节点上的进程能直接访问 Pod IP，反之亦然 | 节点上 `curl` Pod IP 不通 |
| 地址不重叠 | 每个 Pod 拿到的 IP 在集群内唯一 | 路由冲突、偶发串流 |
| 无 NAT 语义 | Pod 看到的自己 IP 就是别人看到的 IP | 应用注册到注册中心的地址不可达 |

这四条合起来的意思是：**从 Pod 的视角看，集群就是一个扁平的大二层网络**。真实物理网络显然不是这样，所以必须有插件来把这件事做成真的。这就是 CNI 的位置。

> Kubernetes 本身不实现 Pod 网络。它只规定了「怎么调用一个网络插件」，把具体实现全部外置。这是典型的接口先于实现的工程设计。

## CNI 是一个被误读很深的接口

CNI（Container Network Interface）是一份规范，定义容器运行时（containerd、CRI-O）如何在创建 Pod 沙箱时调用一个可执行文件，通过环境变量和标准输入把参数传进去，插件把结果写回标准输出。

它的调用时机很具体：Pod 创建时，容器运行时先建好网络命名空间（sandbox），然后调用 CNI 的 `ADD`；Pod 删除时调用 `DEL`。所以 CNI 插件是一个**由运行时驱动的本地二进制程序**，不是常驻进程，也不是 Service。

配置文件放在 `/etc/cni/net.d/`，由 kubelet 通过 `--cni-conf-dir` 传给运行时。下面是一份 Calico 的典型配置，注意 `type` 字段必须与插件二进制同名：

```json
{
  "name": "k8s-pod-network",
  "cniVersion": "0.4.0",
  "plugins": [
    {
      "type": "calico",
      "log_level": "info",
      "datastore_type": "kubernetes",
      "mtu": 1480,
      "ipam": {
        "type": "calico-ipam"
      },
      "policy": {
        "type": "k8s"
      }
    },
    {
      "type": "portmap",
      "capabilities": { "portMappings": true }
    }
  ]
}
```

这份 JSON 里的 `plugins` 数组是 CNI 的链式调用机制：按顺序执行，前一个插件分配 IP、配置路由，后一个 `portmap` 负责把 `hostPort` 做 DNAT。`cniVersion` 必须被运行时支持，0.4.0 是最常见的版本，较新的插件会写 1.0.0。

```bash
# 看节点上到底装了哪个 CNI 配置
ls -l /etc/cni/net.d/
cat /etc/cni/net.d/*.conflist

# 看 CNI 二进制
ls -l /opt/cni/bin/

# 确认 kubelet 传给运行时的路径
ps aux | grep kubelet | tr ' ' '\n' | grep cni
```

常见的误读是把 CNI 等同于「网络功能」。实际上 CNI 只解决 Pod 的 IP 分配与连通性，NetworkPolicy 的规则执行、Service 的负载均衡、Ingress 的路由都不在 CNI 的语义范围内——虽然很多实现（Calico、Cilium）顺手把这些也做了。

## Service 与 CNI 是两套机制

新手最容易混的地方在这里：Pod 网络由 CNI 负责，Service 的虚拟 IP（ClusterIP）由 kube-proxy 负责，两者独立。

Service 的实现链路是：kube-proxy watch Service 和 EndpointSlice，在节点上写 iptables 规则或 IPVS 条目，把访问 ClusterIP 的包做 DNAT 到某个 Pod IP。这个机制对 CNI 完全透明——CNI 看到的就是一个去往 Pod IP 的普通包。

| 组件 | 负责什么 | 数据路径 | 出问题时的症状 |
|---|---|---|---|
| CNI 插件 | Pod IP 分配、跨节点路由、NetworkPolicy | 节点上的路由表与隧道 | Pod 之间 ping 不通、跨节点超时 |
| kube-proxy | ClusterIP 到 Pod IP 的 DNAT | iptables / IPVS / nftables | Service 访问不通但 Pod IP 直连正常 |
| CoreDNS | Service 名到 ClusterIP 的解析 | Pod 内的 DNS 查询 | 域名解析超时、5 秒延迟 |
| Ingress Controller | 七层路由 | 反向代理进程 | 外部访问 404 或 502 |

排障时先判断故障落在哪一层：`kubectl exec` 到 Pod 里直接 `curl <pod-ip>` 通不通，决定是不是 CNI 的问题；通了但 `curl <service-name>` 不通，问题就在 kube-proxy 或 DNS 上。

kube-proxy 的 nftables 模式在 Kubernetes v1.29 进入 Alpha，v1.31 进入 Beta，v1.33 达到 GA（Stable）。它的优势在于增量更新规则而不是整表替换，大规模 Service 下同步延迟明显更低。IPVS 模式早在 v1.11 就已 GA，但需要内核模块支持，且在部分发行版上会与 iptables 模式混用产生规则残留。**在 v1.38 之前，iptables 仍是默认模式**，需要显式在 kube-proxy 配置里写 `mode: nftables` 才会启用，升级集群不会自动切换。

## Overlay 与路由：两条实现路线

CNI 实现大致分两类，取舍非常清晰：

**Overlay（隧道）**：把三层包封装进 UDP 或 VXLAN，靠隧道把不同节点上的 Pod 网段连起来。Calico 的 IPIP/VXLAN 模式、Flannel 的 vxlan 模式都是这一类。优点是**不要求底层网络知道 Pod 网段**，在任何能互通节点 IP 的环境里都能跑；代价是额外的封装头（VXLAN 一般 50 字节）、MTU 必须调小、封装解封消耗 CPU。

**路由（Underlay）**：每个节点把 Pod 网段的路由通过 BGP 宣告给物理网络，物理交换机直接转发。Calico 的 BGP 模式是代表。优点是没有封装开销、性能好、故障路径可观测；代价是**底层网络必须能接受这些路由**，云上 VPC 往往屏蔽 BGP 或路由表条目数有限。

MTU 是 Overlay 里最容易忽略的坑。VXLAN 封装 50 字节，节点 MTU 1500 时 Pod 接口的 MTU 应该是 1450。设错的表现非常迷惑：小包正常，`ping` 通，但 HTTPS 握手、大 JSON 响应卡住或超时——因为大包被丢弃而 ICMP 的 Fragmentation Needed 又被中间设备过滤。

```yaml
# Calico 里改 MTU 的常见做法：在安装清单的 ConfigMap 中显式设置
apiVersion: v1
kind: ConfigMap
metadata:
  name: calico-config
  namespace: kube-system
data:
  veth_mtu: "1450"
```

改完需要滚动重启 `calico-node` DaemonSet。**存量 Pod 的 MTU 不会变**，要重建 Pod 才生效。这一条在排障时极有价值：如果只有新 Pod 正常，老 Pod 异常，先查 MTU 是否被改过。

## NetworkPolicy：CNI 才真正执行

NetworkPolicy 是一个纯声明式对象，Kubernetes 控制面只负责存储和校验，**没有任何组件会执行它**，除非 CNI 插件支持。Flannel 默认不支持（需要 Calico 提供策略能力），Calico、Cilium、Antrea 支持。

语义上要记住三点：策略是**白名单**，一旦某个 Pod 被任何一条策略选中，未明确允许的流量就被拒绝；`ingress` 和 `egress` 两个方向独立；`namespaceSelector` 与 `podSelector` 写在同一个 `from` 元素里是「与」，分写在两个元素里是「或」。

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: api-allow-web
  namespace: prod
spec:
  podSelector:
    matchLabels:
      app: api
  policyTypes: ["Ingress", "Egress"]
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: web
      ports:
        - protocol: TCP
          port: 8080
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
      ports:
        - protocol: UDP
          port: 53
```

最后那段 `egress` 规则非常关键：**一旦给 Pod 加了 egress 策略，DNS 解析就会被默认拒绝**，Pod 会卡在解析域名上，表现为「连不上数据库但 IP 能通」。正确做法是把 DNS 的出向规则显式放行，`kubernetes.io/metadata.name` 这个标签从 v1.21 起自动打在命名空间上，可以放心用于选择。

> NetworkPolicy 的生效依赖数据面实现，测试必须在真实集群上做。`kubectl apply` 成功不代表策略在跑，`kubectl get networkpolicy` 里对象存在也不代表 CNI 已经编译出规则。

## 排障顺序与常见坑

一套行之有效的顺序，从最便宜的手段开始：

```bash
# 1. Pod 有没有 IP、跑在哪个节点
kubectl get pod -o wide -n prod

# 2. 同节点 Pod 互通（排除 CNI 跨节点问题）
kubectl exec -it web-0 -n prod -- ping -c 2 10.244.1.15

# 3. 跨节点 Pod 互通
kubectl exec -it web-0 -n prod -- ping -c 2 10.244.2.31

# 4. Pod IP 通但 Service 不通 → 查 kube-proxy
kubectl exec -it web-0 -n prod -- wget -qO- http://api.prod.svc.cluster.local:8080/healthz

# 5. 看 Service 后端
kubectl get endpointslices -n prod -l kubernetes.io/service-name=api

# 6. 看节点上的转发规则
iptables-save | grep -c KUBE-SERVICES
ip route | grep 10.244
```

几个高频坑值得单列：

**`br_netfilter` 没开**。节点需要 `net.bridge.bridge-nf-call-iptables=1`，否则走网桥的包不经过 iptables，Service 的 DNAT 规则失效。kubeadm 会检查，手装的集群经常漏。

**IP 地址池耗尽**。Calico 的 IPPool、Cilium 的 podCIDR 都是有限资源。默认 `/24` 的 podCIDR 只有 254 个地址，节点上 Pod 密度一高就报 `failed to allocate an IP`，新 Pod 卡在 `ContainerCreating`。扩容 IPPool 或改用更大网段，但**已分配的地址不会自动迁移**。

**CoreDNS 的 5 秒超时**。`ndots:5` 让解析器先试 `api.prod.svc.cluster.local.prod.svc.cluster.local` 之类的组合，超过 UDP 包大小后触发 TCP 重试，出现稳定的 5 秒延迟。解法是在 Pod 的 `dnsConfig.options` 里调低 `ndots`，或者用 NodeLocal DNSCache。

**CNI 插件升级后老 Pod 丢配置**。CNI 二进制升级、配置改名后，旧 Pod 的 `DEL` 调用可能失败，留下残留的 veth 和 IP 分配记录。要手动清 `/var/lib/cni/networks/` 下的分配表，否则地址池会缓慢泄漏。

**hostNetwork 的 Pod 不受 CNI 管**。用 `hostNetwork: true` 的 Pod 直接拿节点 IP，`kubectl get pod -o wide` 里显示节点地址。这类 Pod 的端口会与节点上其他进程冲突，且不走 NetworkPolicy。

## 参考资料

- Kubernetes 官方文档：Cluster Networking、Network Policies（kubernetes.io/docs/concepts/services-networking/）
- CNI 规范：containernetworking/cni 仓库 SPEC.md（v1.1.0）
- Calico 文档：Determining the MTU、IP pool 配置
- Kubernetes 官方文档：kube-proxy 与 nftables 代理模式（v1.29+）
