---
title: Kubernetes 核心对象：Pod、Deployment、Service 与 Ingress
slug: kubernetes-core-concepts
date: 2026-12-21
description: 从 Pod 到 Ingress 逐层拆解四个核心对象，讲清各自解决什么问题、字段如何关联，以及新手常踩的坑。
category: 云原生
tags: [Kubernetes, 容器, 云原生]
seeAlso: [kubernetes-scheduler, kubernetes-network-cni, kubernetes-storage-pv-pvc, container-runtime-oci]
aliases: [K8s, Kubernetes, Pod, Deployment]
---

新手写 YAML 出错，多半不是语法写错了，而是没弄清四个对象彼此怎么挂在一起：入口把域名和路径转给谁，谁靠标签挑中后端，谁又负责副本的滚动更新。Pod 也不是容器的别名，而是一组共用网络与存储的容器，重建之后 IP 就会变。把这条自上而下的链路先在图上看明白，再看各自解决什么问题、字段之间怎么呼应，排查时就不会从错误的方向下手。

## 先建立一张对象关系图

Kubernetes 的对象很多，但日常写 YAML 时反复出现的就是这四个。它们是一条自上而下的链路：

| 对象 | 解决的问题 | 关键字段 | 生命周期 |
|---|---|---|---|
| Pod | 最小调度单元，一组共享网络与存储的容器 | `spec.containers`、`spec.volumes` | 会被重建，IP 会变 |
| Deployment | 声明式地管理 Pod 副本与滚动更新 | `replicas`、`selector`、`template` | 长期存在 |
| Service | 给一组 Pod 一个稳定的虚拟 IP 与 DNS 名 | `selector`、`ports`、`type` | 长期存在 |
| Ingress | 七层入口，把域名和路径路由到 Service | `rules`、`tls` | 长期存在 |

链路是：Ingress 路由到 Service，Service 通过 label selector 选中 Pod，Pod 由 Deployment 的 ReplicaSet 创建和维护。记住这条链路，绝大多数 YAML 就不会写错。

## Pod：不是容器，而是容器的组

Pod 里的容器**共享同一个网络命名空间**，因此它们用 `localhost` 互相访问，端口不能冲突；也可以共享 volume。典型用法是主容器加 sidecar（日志采集、代理、配置热更新）。

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: web
  labels:
    app: web
spec:
  containers:
    - name: nginx
      image: nginx:1.27-alpine
      ports:
        - containerPort: 80
      resources:
        requests:
          cpu: 100m
          memory: 128Mi
        limits:
          cpu: 500m
          memory: 256Mi
```

几个要点：

- `requests` 是调度依据，`limits` 是上限。内存超 limit 会被 OOMKill，CPU 超 limit 只会被节流。
- 生产环境几乎不会裸写 Pod，因为 Pod 被删除或节点故障后不会自动回来。Pod 只是 Deployment、DaemonSet、Job 的产物。
- 一个 Pod 的 IP 是临时的，重建就变。这正是需要 Service 的原因。

## Deployment：声明式副本管理

Deployment 描述「我要 N 个长这样的 Pod」，由它生成 ReplicaSet，再由 ReplicaSet 创建 Pod。

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: nginx
          image: registry.example.com/web:1.4.2
          ports:
            - containerPort: 80
          readinessProbe:
            httpGet:
              path: /healthz
              port: 80
            periodSeconds: 5
          livenessProbe:
            httpGet:
              path: /healthz
              port: 80
            initialDelaySeconds: 10
```

`selector.matchLabels` 必须能匹配 `template.metadata.labels`，否则 API Server 直接拒绝。`maxUnavailable: 0` 配合 `maxSurge: 1` 表示先起新 Pod 再删旧 Pod，滚动期间容量不下降。

探针的区别值得单独记：`readinessProbe` 失败只是把 Pod 从 Service 端点里摘掉，不重启；`livenessProbe` 失败会重启容器。把启动慢的服务用 liveness 探针去查，是常见的「无限重启」来源，这种情况应该用 `startupProbe`。

更新与回滚：

```bash
kubectl set image deploy/web nginx=registry.example.com/web:1.4.3
kubectl rollout status deploy/web
kubectl rollout history deploy/web
kubectl rollout undo deploy/web --to-revision=2
```

## Service：给一组 Pod 一个稳定入口

Service 通过 label selector 找到后端 Pod，维护一组 Endpoint（默认由 EndpointSlice 承载），并用 kube-proxy 的 iptables/IPVS 规则做四层转发。

```yaml
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  type: ClusterIP
  selector:
    app: web
  ports:
    - port: 80
      targetPort: 80
      name: http
```

访问方式：同命名空间内直接 `curl http://web`，跨命名空间用 `http://web.default.svc.cluster.local`。DNS 名由 Service 名称、命名空间、`svc.cluster.local` 拼成。

| type | 作用 | 适用场景 |
|---|---|---|
| ClusterIP | 仅集群内可访问的虚拟 IP（默认） | 内部服务间调用 |
| NodePort | 在每个节点上开一个 30000-32767 的端口 | 临时调试、自建 LB 后端 |
| LoadBalancer | 向云厂商申请外部负载均衡器 | 云上暴露单个服务 |
| ExternalName | 返回一条 CNAME | 把外部依赖映射成集群内域名 |

常见坑：`selector` 写错（比如少一个 label）不会报错，Service 照常创建，只是 `kubectl get endpointslices` 里没有后端，访问超时。另外 `targetPort` 要指向容器实际监听的端口，不是 `containerPort` 的声明值（两者常常相同，但不等价）。

## Ingress：七层路由

Ingress 只是一份路由规则的声明，真正生效需要集群里有 Ingress Controller（nginx、Traefik、ALB 等）。没有 Controller 时 Ingress 对象创建成功但什么也不会发生。

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
  annotations:
    nginx.ingress.kubernetes.io/proxy-body-size: "20m"
spec:
  ingressClassName: nginx
  tls:
    - hosts:
        - notes.example.com
      secretName: notes-tls
  rules:
    - host: notes.example.com
      http:
        paths:
          - path: /api
            pathType: Prefix
            backend:
              service:
                name: api
                port:
                  number: 80
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web
                port:
                  number: 80
```

`pathType` 必须显式填写，`Prefix` 按路径段前缀匹配，`Exact` 精确匹配。同一条规则里多条 path 按最长匹配优先，顺序无关。

## 配置、命名空间与配额

四个核心对象之外，还有几个几乎每个项目都会用到的配套对象，理解它们能省掉很多返工。

**ConfigMap 与 Secret** 负责把配置从镜像里拿出来。ConfigMap 存普通配置，Secret 存密码、令牌、证书。两者的用法一样，可以作为环境变量注入，也可以挂成文件：

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: web-config
data:
  LOG_LEVEL: info
  FEATURE_NEW_EDITOR: "true"
---
apiVersion: v1
kind: Secret
metadata:
  name: web-secret
type: Opaque
stringData:
  DATABASE_URL: postgres://app:pass@db:5432/app
```

注意 `stringData` 允许写明文，API Server 会帮你转成 base64；`data` 则要求自己先编码。无论哪种，Secret 都只是编码而非加密，能读这个命名空间 Secret 的人就能看到明文，必须配 RBAC，并在 etcd 上开启静态加密。

**环境变量注入的更新问题**是这里的头号坑：用 `envFrom` 注入的配置，在 ConfigMap 更新后不会自动生效，必须重启 Pod；挂载成文件的 ConfigMap 会在一分钟左右自动同步，但应用得自己监听文件变化。所以改完配置记得 `kubectl rollout restart deploy/web`。

**Namespace** 提供逻辑隔离：资源名在命名空间内唯一，RBAC 和配额也按命名空间划分。默认的 `default` 命名空间适合练手，生产上按团队或环境拆分（`prod`、`staging`、`team-a`）。跨命名空间的服务调用要用完整域名 `service.namespace.svc.cluster.local`，只写服务名是解析不到的。

**ResourceQuota 与 LimitRange** 防止某个团队把集群吃光：Quota 限制整个命名空间的资源总量与对象数量，LimitRange 给没有声明 requests/limits 的 Pod 兜底默认值。没有 LimitRange 时，一个不写 limits 的 Pod 可以占满整台机器，调度器也失去了判断依据。

**HPA（水平自动伸缩）** 按指标自动调整 Deployment 的 `replicas`：

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: web
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: web
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

前提是 Pod 声明了 `resources.requests.cpu`，因为利用率是相对 requests 计算的；没有 requests，HPA 会报 `unknown` 而无法伸缩。`autoscaling/v2` 还支持内存和自定义指标，但 CPU 之外的指标需要额外的适配器（如 Prometheus Adapter）。

## 一个完整的发布流程

把上面的对象拼在一起，一次典型发布涉及的动作是这样的：

```bash
# 1. 构建并推送带版本号的镜像
docker build -t registry.example.com/web:1.4.2 .
docker push registry.example.com/web:1.4.2

# 2. 更新 Deployment 的镜像，触发滚动更新
kubectl set image deploy/web nginx=registry.example.com/web:1.4.2 -n prod

# 3. 等待滚动完成
kubectl rollout status deploy/web -n prod --timeout=180s

# 4. 确认 Service 后端已切换
kubectl get endpointslices -n prod -l kubernetes.io/service-name=web

# 5. 从集群外验证入口
curl -sI https://notes.example.com/ | head -n 1
```

第 2 步之后，Deployment 会新建一个 ReplicaSet，把新副本数逐步加上去，同时把旧 ReplicaSet 缩到 0，过程受 `maxSurge` 和 `maxUnavailable` 控制。如果新 Pod 的 `readinessProbe` 一直不通过，滚动就会卡住：`kubectl rollout status` 一直等到超时，`kubectl describe deploy web` 的 Conditions 里会出现 `ProgressDeadlineExceeded`，再用 `kubectl get rs` 找到新 ReplicaSet 名下的 Pod 查日志。

要中止或回退，`kubectl rollout undo deploy/web -n prod` 会切回上一个 ReplicaSet。注意它只回退镜像与 Pod 模板，**不会回退 ConfigMap、Secret 和数据库结构**。配置类变更需要另外的版本管理手段，比如把 ConfigMap 一并纳入 Git，用 GitOps 工具同步，或者让配置变更也走一次带版本的发布。

## 排查顺序

```bash
kubectl get pod -o wide            # 状态、所在节点、IP
kubectl describe pod web-xxxx      # Events 里通常已经写明失败原因
kubectl logs web-xxxx --previous   # 看上一次崩溃容器的日志
kubectl get endpointslices -l kubernetes.io/service-name=web
kubectl exec -it web-xxxx -- sh -c 'wget -qO- http://api'
kubectl get ingress web -o wide    # 看 ADDRESS 是否已分配
```

顺序建议自下而上：Pod 是否 Running、Endpoint 是否有 IP、Service 内网能否通、Ingress 是否拿到地址。跳过前两层直接查 Ingress 是最容易浪费时间的地方。

把这份清单按 Pod 状态倒推会更省事。`Pending` 多半是调度失败：节点资源不足、PVC 没绑定、`nodeSelector` 或污点不匹配，`describe pod` 的 Events 里会直接写 `FailedScheduling`。`ImagePullBackOff` 是拉镜像失败：仓库地址写错、私有仓库没配 `imagePullSecrets`、镜像 tag 不存在。`CrashLoopBackOff` 是容器起来又退出：启动命令错误、依赖连不上、配置缺失，看 `logs --previous` 就能定位。`Running` 但 READY 是 `0/1`，则是 `readinessProbe` 没过，此时 Service 不会转发流量，应用本身可能没问题，是探针路径或端口配错了。

还有一个反复出现的困惑：改了 YAML 却没生效。先确认 `kubectl apply -f` 是不是真的应用到了同一个命名空间，再用 `kubectl diff -f deploy.yaml` 看差异，用 `kubectl get deploy web -o jsonpath='{.spec.template.spec.containers[*].image}'` 确认集群里实际跑的镜像。很多「配置不生效」最后发现是改的是本地文件，集群里那份没动。

## 参考资料

- Kubernetes 官方文档：Pods、Deployments、Service、Ingress
- Kubernetes 官方文档：Resource Management for Pods and Containers
- 《Kubernetes 权威指南》，龚正等
- Kubernetes 官方文档：DNS for Services and Pods
