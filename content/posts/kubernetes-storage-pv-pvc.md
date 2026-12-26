---
title: K8s 存储：PV、PVC 与 StorageClass
slug: kubernetes-storage-pv-pvc
date: 2026-10-25
description: 讲清 PV 与 PVC 的绑定逻辑、StorageClass 的动态供给流程，以及回收策略和访问模式里藏着的坑。
category: 云原生
tags: [Kubernetes, 存储, 云原生]
---

工作负载只声明需要多大、什么特性的存储，至于这块存储由谁提供、怎么供应，交给集群自己去配——这份申请与实物的拆分，正是 PV、PVC 与存储类三个对象各占一层的理由。申请与实物是一对一独占绑定，一旦绑定，有些字段就再也不能改；动态供给又派生出等待首个消费者、回收策略、访问模式这些容易踩空的地方。把这些关系摆清楚，Pending 的卷和删不掉的数据就有了解释。

## 三个对象的关系

Kubernetes 的存储抽象解决一个问题：**让 Pod 描述「我要一块多大、什么特性的存储」，而不必知道这块存储具体是谁提供的**。做法是把「声明」和「实物」拆开。

| 对象 | 角色 | 由谁创建 | 生命周期 |
|---|---|---|---|
| PV | 集群里的一块实际存储 | 管理员手工，或由 provisioner 动态创建 | 集群级，独立于 Pod |
| PVC | 用户对存储的申请 | 用户或工作负载 | 命名空间级 |
| StorageClass | 供给模板，描述用哪个 provisioner、什么参数 | 管理员 | 集群级 |

绑定过程是：PVC 创建后，控制器找一个满足条件的 PV（容量不小于请求、访问模式匹配、`storageClassName` 一致、标签选择器匹配），然后把两者互相写入 `spec.volumeName` 与 `claimRef`，状态变成 Bound。绑定是**一对一、独占**的，一个 PV 只能绑一个 PVC。

`kubectl get pvc` 里 `Pending` 是这里最常见的状态，含义是「没有匹配的 PV」。原因通常是 `storageClassName` 写错了，或者容量、访问模式对不上。

> 一个容易忽视的点：PVC 一旦 Bound，`spec.volumeName` 就不可修改。想换存储只能新建 PVC，而且 `volumeName` 与 `resources.requests.storage` 在绑定后都不允许再改。

## 静态供给：手工创建 PV

静态供给适合外部已存在的存储，比如 NFS、已有 SAN 卷。管理员先建 PV，用户再建 PVC 去匹配。

```yaml
apiVersion: v1
kind: PersistentVolume
metadata:
  name: pv-nfs-data
spec:
  capacity:
    storage: 20Gi
  accessModes:
    - ReadWriteMany
  persistentVolumeReclaimPolicy: Retain
  storageClassName: manual
  nfs:
    server: 10.0.0.10
    path: /exports/data
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: data
  namespace: prod
spec:
  accessModes:
    - ReadWriteMany
  storageClassName: manual
  resources:
    requests:
      storage: 20Gi
```

PVC 请求 20Gi，PV 提供 20Gi，绑定成功。如果 PVC 只请求 10Gi，依然会绑到 20Gi 的 PV 上，**多出来的容量不可用也不可退**。这就是静态供给的浪费来源，也是生产上更推荐动态供给的原因。

## 动态供给：StorageClass

有了 StorageClass，用户只写 PVC，指定 `storageClassName`，集群里的 provisioner 会按模板新建 PV。云上的 EBS、云硬盘、网络存储，本地的 OpenEBS、Longhorn、Rook-Ceph 都走这条路。

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd
  annotations:
    storageclass.kubernetes.io/is-default-class: "true"
provisioner: ebs.csi.aws.com
parameters:
  type: gp3
  iops: "6000"
  throughput: "250"
  encrypted: "true"
  csi.storage.k8s.io/fstype: ext4
volumeBindingMode: WaitForFirstConsumer
allowVolumeExpansion: true
reclaimPolicy: Delete
```

几个字段逐个说清楚：

- `provisioner` 必须是集群里真实存在的 CSI 驱动名。云上由 cloud-provider 或 AWS EBS CSI Driver、GCE PD CSI Driver 提供；AWS EBS CSI Driver 从 Kubernetes v1.23 起是唯一受支持的方式，树内的 `kubernetes.io/aws-ebs` 已在 v1.27 移除。
- `parameters` 会原样传给 CSI 驱动，具体键名要看驱动文档，写错不会报错，只是驱动忽略。
- `volumeBindingMode` 是最关键的开关，见下一节。
- `allowVolumeExpansion: true` 才能在线扩容 PVC。该能力在 v1.11 进入 Beta、v1.24 达到 GA，但**仍然要求 CSI 驱动实现 `ControllerExpandVolume`**，且只有 XFS、Ext3、Ext4 文件系统能被自动扩展。
- `reclaimPolicy` 默认是 `Delete`。生产上对重要数据要显式写 `Retain`，否则删掉 PVC 后云盘会被真的删掉。

集群只能有一个默认 StorageClass，靠注解 `storageclass.kubernetes.io/is-default-class: "true"` 标记。PVC 不写 `storageClassName` 时，admission 插件 `DefaultStorageClass` 会填上默认类的名字——注意是「填上」，不是「留空」。想让 PVC 强制不动态供给，要写 `storageClassName: ""`。

## WaitForFirstConsumer：为什么必须等 Pod

`volumeBindingMode` 只有两个值：

| 模式 | 行为 | 适用 |
|---|---|---|
| Immediate | PVC 创建后立即建 PV 并绑定 | 存储与节点拓扑无关（NFS、某些网络存储） |
| WaitForFirstConsumer | 等第一个使用它的 Pod 被调度，再按 Pod 所在节点/可用区创建卷 | 云盘、本地盘等拓扑相关的存储 |

Immediate 模式的坑在云上很典型：PVC 建好时卷在哪个可用区是随机的，Pod 被调度到另一个可用区，`VolumeBinding` 插件发现卷过不来，Pod 永久 Pending，Events 里写 `node(s) had volume node affinity conflict`。WaitForFirstConsumer 让调度器先选节点、再让 provisioner 在同一个可用区建卷，从根上消除了这个问题。

代价是：PVC 在 Pod 出现之前一直 Pending，这**不是故障**。看 `kubectl get pvc` 里的 `WaitForFirstConsumer` 事件就知道。另一个副作用是，如果 Pod 因为其他原因（资源不足、污点）调度不上去，PVC 也会一直 Pending，两个问题会叠在一起，需要看 Pod 的事件而不是 PVC 的。

> 用云盘时几乎总是应该选 WaitForFirstConsumer。用 Immediate 是「先给卷挑一个区，再让 Pod 去那个区」，而集群里其他 Pod 往往已经占满了那个区。

## 访问模式与卷模式

`accessModes` 是声明式的，实际是否支持要看后端：

| 模式 | 缩写 | 含义 | 典型后端 |
|---|---|---|---|
| ReadWriteOnce | RWO | 只能被**单个节点**读写 | EBS、云硬盘、本地盘 |
| ReadOnlyMany | ROX | 多节点只读 | NFS、CephFS |
| ReadWriteMany | RWX | 多节点读写 | NFS、CephFS、SMB |
| ReadWriteOncePod | RWOP | 只能被**单个 Pod** 读写 | 支持 CSI 的后端（v1.22 alpha，v1.27 beta，v1.29 GA） |

这里最容易误解的是 RWO 的粒度：它约束的是**节点**，不是 Pod。同一节点上的多个 Pod 可以同时挂同一块 RWO 卷。所以「用 RWO 卷给同一 Deployment 的三个副本共享数据」在单节点上能跑通，一旦调度器把副本分散到不同节点，后两个 Pod 会卡在 `ContainerCreating` 报 `Multi-Attach error`。这是分布式应用部署到 K8s 时最经典的存储坑。

RWOP（ReadWriteOncePod）正是为解决这个场景加的，语义是「只允许一个 Pod」，但需要后端 CSI 驱动支持，且副本数必须为 1，不能当共享存储用。

卷模式 `volumeMode` 有 `Filesystem`（默认）和 `Block` 两种。Block 模式把裸设备直接给 Pod，适合 Oracle RAC、自研存储引擎这类自己管理文件系统的场景，用 `volumeDevices` 而不是 `volumeMounts` 挂载。

## StatefulSet：为什么需要 volumeClaimTemplates

Deployment 的 Pod 是可互换的，共享一个 PVC 会互相踩数据。StatefulSet 用 `volumeClaimTemplates` 给每个副本生成独立的 PVC，名字是 `<模板名>-<Pod名>`：

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: mysql
  namespace: prod
spec:
  serviceName: mysql
  replicas: 3
  selector:
    matchLabels:
      app: mysql
  template:
    metadata:
      labels:
        app: mysql
    spec:
      containers:
        - name: mysql
          image: mysql:8.4
          volumeMounts:
            - name: data
              mountPath: /var/lib/mysql
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: fast-ssd
        resources:
          requests:
            storage: 100Gi
```

必须知道的边界：

- 删掉 StatefulSet **不会**删除它创建的 PVC。这是有意为之——数据不该随编排对象消失。清理要手工做：`kubectl delete pvc -l app=mysql -n prod`。
- 缩容时 PVC 也保留，再扩容回来能复用。
- 改 `volumeClaimTemplates` 里的 `storage` 不会更新已有 PVC，只会影响新副本。已有 PVC 得手工 `kubectl patch` 触发扩容（前提是 StorageClass 开了 `allowVolumeExpansion`）。
- 扩容文件系统后，有些 CSI 驱动需要重启 Pod 才能完成最后的 `NodeExpandVolume`。

```bash
# 在线扩容一块 PVC
kubectl patch pvc data-mysql-0 -n prod --type=merge -p '{"spec":{"resources":{"requests":{"storage":"150Gi"}}}}'
kubectl get pvc data-mysql-0 -n prod -w

# 看卷到底挂在哪、什么状态
kubectl describe pvc data-mysql-0 -n prod | sed -n '/Events/,$p'
kubectl get pv pvc-2f1c... -o jsonpath='{.spec.nodeAffinity}{"\n"}'
```

## 常见坑与排障

**Pending 分两类**。PVC 是 Pending，看 `kubectl describe pvc` 的 Events：`no persistent volumes available for this claim` 说明没有匹配 PV；`waiting for first consumer to be created` 是 WaitForFirstConsumer 的正常表现。Pod 是 Pending 且 Events 里出现 `FailedScheduling ... pod has unbound immediate PersistentVolumeClaims`，则是 PVC 还没绑定，先解决 PVC 的问题。

**`Multi-Attach error for volume`**。RWO 卷被挂到两个节点，通常是滚动更新时旧 Pod 还没完全终止、新 Pod 已经在别的节点起来。解法是给 Deployment 用 `strategy.type: Recreate`，或者等旧 Pod 彻底退出（给 `terminationGracePeriodSeconds` 留够时间），或者换支持 RWX 的后端。

**回收策略选错会丢数据**。`reclaimPolicy: Delete` 在 PVC 删除时会连带删掉后端卷。重要数据的 StorageClass 一定要写 `Retain`。Retain 之后 PV 状态变成 `Released`，此时它仍绑着旧的 claimRef，新 PVC 绑不上，需要管理员手工清掉 `spec.claimRef` 才能复用。这个「Released 状态」常被误判为故障。

**CSI 驱动没装**。StorageClass 建了、PVC 建了、provisioner 名字写对了，但集群里没有对应的 CSI 驱动 Pod，PVC 会永远 Pending，Events 里写 `failed to provision volume with StorageClass`。装驱动时注意它依赖的节点插件 DaemonSet 和 sidecar 容器（`csi-provisioner`、`csi-attacher`、`node-driver-registrar`）是否都 Running。

**`subPath` 挂载导致 ConfigMap 不更新**。`volumeMounts` 里用 `subPath` 会阻止 Kubernetes 的原子替换，挂进去的 ConfigMap 从此不再同步。这是存储和配置交界处的经典坑，需要热更新的配置不要用 subPath。

**本地存储的节点亲和**。local PV 绑定到具体节点，Pod 必须落在同一节点。用 `nodeAffinity` 表达，配合 WaitForFirstConsumer 才不容易出现 Pending。本地盘的好处是性能，代价是没有副本、节点坏了数据就没了，只能靠上层复制（如 Ceph、Longhorn）解决。

## 参考资料

- Kubernetes 官方文档：Persistent Volumes、Storage Classes、Dynamic Volume Provisioning（kubernetes.io/docs/concepts/storage/）
- Kubernetes 官方文档：StatefulSets 与 Volume Claim Templates
- Kubernetes 官方文档：CSI 卷扩容（Recovering from Failure / Expanding Persistent Volumes）
- Kubernetes v1.27 Release Notes：移除树内 aws-ebs / gce-pd provisioner
