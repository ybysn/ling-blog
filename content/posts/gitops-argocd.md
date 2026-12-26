---
title: GitOps 与 Argo CD
slug: gitops-argocd
date: 2026-10-17
description: 从 GitOps 的四条原则讲到 Argo CD 的同步机制，说清同步状态与配置漂移背后真实的工程问题。
category: 云原生
tags: [GitOps, ArgoCD, 持续交付]
---

过去的交付流程是流水线攥着集群凭据，测试一过就远程把清单推上去，生产环境的访问权因此散落在构建系统里。另一种做法把方向掉转过来：集群里跑一个组件，自己盯着仓库里的期望状态往下拉，发现实际与期望不符就纠回去。好处是凭据不再外流，代价是生效路径上多了几段延迟，也得让集群能出网读仓库。文章讲清四条原则的分界意义、Argo CD 各组件如何分工、同步状态与配置漂移怎么读，以及环境一多之后模板化生成的解法。

## 四条原则

GitOps 这个词由 Weaveworks 在 2017 年提出，核心是四条原则（OpenGitOps 后来整理成正式定义）：

1. **声明式**：整个系统的期望状态用声明式方式描述。
2. **版本化且不可变**：期望状态存在 Git 里，保留完整历史。
3. **自动拉取**：集群里的 agent 主动拉取期望状态并应用。
4. **持续调谐**：agent 不断对比实际状态与期望状态，有偏差就纠正。

第三条是它与传统 CI/CD 的分水岭。传统流水线是「推」模型：CI 通过后，流水线拿凭据去 `kubectl apply`。GitOps 是「拉」模型：集群里的 agent 自己看 Git，不需要外部系统持有集群凭据。

这个差别在安全上很实在：**CI 系统不再需要生产集群的 kubeconfig**。被攻破的 CI 最多能改 Git（还要过 PR 审核），不能直接对集群做任意操作。反过来，集群需要出网访问 Git，这在隔离环境里是个需要提前规划的约束。

> 拉模型的代价是反馈延迟。从提交到集群生效，中间有 Git 合并、webhook 触发、Argo CD 轮询或事件通知、同步执行几段。默认轮询周期是 3 分钟，用 webhook 可以缩短到秒级，但 webhook 需要 Argo CD 的 API 能从 Git 服务端访问到。

> GitOps 不是「把 YAML 放进 Git」。如果每次发布还是靠人 `kubectl apply`，Git 只是备份。只有当集群状态完全由 Git 推导、且任何手工改动都会被自动纠正时，GitOps 才成立。

## Argo CD 的架构

Argo CD 由几个组件构成：

| 组件 | 职责 | 是否有状态 |
|---|---|---|
| `argocd-server` | API 与 Web UI，处理用户操作 | 无 |
| `repo-server` | 拉取 Git 仓库、渲染清单（Helm/Kustomize/Jsonnet） | 无（有本地缓存） |
| `application-controller` | 对比期望与实际，执行同步 | 无（状态在 CRD） |
| `applicationset-controller` | 根据模板批量生成 Application | 无 |
| `redis` | 缓存 | 有，但可丢弃 |
| `dex` | SSO 认证（可选） | 无 |

Application 是核心 CRD，它描述「哪个 Git 仓库的哪个路径，部署到哪个集群的哪个命名空间」：

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: api-prod
  namespace: argocd
spec:
  project: prod
  source:
    repoURL: https://git.example.com/platform/deploy.git
    targetRevision: main
    path: apps/api/overlays/prod
    kustomize:
      images:
        - registry.example.com/api:1.4.2
  destination:
    server: https://kubernetes.default.svc
    namespace: prod
  syncPolicy:
    automated:
      prune: true
      selfHeal: true
    syncOptions:
      - CreateNamespace=false
      - ServerSideApply=true
    retry:
      limit: 5
      backoff:
        duration: 10s
        factor: 2
        maxDuration: 3m
```

`targetRevision: main` 意味着跟分支。生产环境更稳妥的做法是跟 tag 或 commit SHA——分支上的一个错误提交会被自动同步到生产。`syncPolicy.automated.selfHeal: true` 是 GitOps 的「纠偏」开关：有人手工改了 Deployment 的副本数，Argo CD 会在检测到 OutOfSync 后改回去。

`prune: true` 让 Argo CD 删除「Git 里已经不存在、但集群里还在」的资源。这个开关是双刃剑：**它会让一次错误的 Git 提交直接删掉生产资源**。建议在关键环境先关掉，或者配 `PrunePropagationPolicy` 与 `PruneLast`。

`ServerSideApply: true` 在 Argo CD 2.5+ 可用，用服务端 apply 替代客户端 apply，能正确处理字段所有权，减少与 HPA、其他控制器的字段冲突。代价是需要 Kubernetes 1.16+，且 CRD 的 schema 要准确。

## 同步与漂移

Argo CD 的 Sync Status 只有三个值：`Synced`、`OutOfSync`、`Unknown`。Health Status 是另一套：`Healthy`、`Progressing`、`Degraded`、`Suspended`、`Missing`。两者独立——一个应用可以 `Synced` 但 `Degraded`（清单对了，但 Pod 起不来）。

```bash
argocd app list
argocd app get api-prod
argocd app diff api-prod
argocd app sync api-prod --prune --timeout 300
argocd app history api-prod
argocd app rollback api-prod 12
```

`argocd app rollback` 回到的是某次 sync 的版本，它本质上是「把 Git 里那次的 commit 重新应用」。如果那次的 commit 已经被 revert，回滚可能会和当前 HEAD 打架。**Argo CD 的 rollback 不是 Git 回滚**，真正的回滚应该是 `git revert` 然后让自动同步生效。

漂移（drift）的三个常见来源：

**HPA 改 replicas**。Git 里写 `replicas: 3`，HPA 改成 10，Argo CD 看到 OutOfSync 就想改回 3。解决方案是在 Application 里配 `ignoreDifferences`，或者用 `RespectIgnoreDifferences`，更彻底的做法是把 `replicas` 从 Git 里去掉（HPA 管理的 Deployment 不应该在 Git 里写死副本数）。

```yaml
spec:
  ignoreDifferences:
    - group: apps
      kind: Deployment
      jsonPointers:
        - /spec/replicas
```

**Webhook 注入的字段**。Istio 注入的 sidecar、cert-manager 注入的 annotation、service mesh 的 labels，都会被 Argo CD 视为「Git 里没有、集群里有」。在 2.x 里用 `ignoreDifferences` 逐条排除，或者用 `managedFieldsManagers` 声明「这些字段属于别的控制器」。

**CRD 的默认值**。API Server 会给 CRD 字段填默认值，这些默认值不在 Git 里。`ServerSideApply` 模式下影响小，客户端 apply 模式下会反复 OutOfSync。

## ApplicationSet：多集群的标准做法

手动为每个环境写一个 Application，环境一多就难以维护。ApplicationSet 用模板批量生成：

```yaml
apiVersion: argoproj.io/v1alpha1
kind: ApplicationSet
metadata:
  name: api
  namespace: argocd
spec:
  goTemplate: true
  generators:
    - list:
        elements:
          - env: staging
            cluster: https://staging.k8s.example.com
          - env: prod
            cluster: https://prod.k8s.example.com
  template:
    metadata:
      name: "api-{{.env}}"
    spec:
      project: "{{.env}}"
      source:
        repoURL: https://git.example.com/platform/deploy.git
        targetRevision: main
        path: "apps/api/overlays/{{.env}}"
      destination:
        server: "{{.cluster}}"
        namespace: "{{.env}}"
```

`goTemplate: true` 从 Argo CD 2.5 起可用，用的是 Go 模板语法（`{{.env}}`）；不开启时是旧版的 fasttemplate 语法（`{{env}}`）。两者混用会渲染出奇怪的结果，迁移时要一次改完。

`generators` 还支持 `clusters`（自动发现 Argo CD 已注册的集群）、`git`（扫描 Git 目录结构）、`pullRequest`（为每个 PR 生成一个预览环境）。`pullRequest` 生成器配合 PR 的自动清理，是「每个 PR 一个环境」的最省事实现。

## 常见坑

**仓库要拆成「应用代码」与「部署清单」两个**。同一个仓库里既放业务代码又放生产清单，会导致「改一行代码就触发生产同步」，评审压力很大。常见拆分是 `app` 仓库（代码、Dockerfile、CI）与 `deploy` 仓库（清单、环境差异）。CI 在构建成功后只做一件事：把新镜像 tag 写进 `deploy` 仓库的 overlay 文件并开 PR。这个 PR 就是一次变更评审，Argo CD 检测到合并后自动同步。这种「CI 只写 Git、CD 只读 Git」的分工，比 CI 直接操作集群更可控。

**清单仓库的目录结构决定爆炸半径**。按「服务 × 环境」组织（`apps/<服务>/overlays/<环境>`）时，一次同步只影响一个服务的环境；按「环境」组织（`envs/prod/*`）时，一个 Application 覆盖整个生产环境，任何提交都会让整个环境重新同步。前者更安全，代价是 Application 数量变多，需要用 ApplicationSet 生成。

**Argo CD 自己也要被 GitOps 管理**。`argocd` 命名空间里的 Deployment、ConfigMap 如果不在 Git 里，升级 Argo CD 就是一次手工操作，且升级后可能出现「配置漂移」。标准做法是让一个专门的 Application 管理 `argoproj/argo-cd` 这个 Helm chart，用 `ServerSideApply` 避免 CRD 太大导致客户端 apply 报 `metadata.annotations: Too long`——这个错误是 Argo CD 升级时的高频故障，原因是客户端 apply 把整个清单写进了一个 annotation，超过 256KB 限制。

**仓库凭据**。Argo CD 需要读私有仓库。用 HTTPS + token 或 SSH key，都存在 `argocd` 命名空间的 Secret 里。**不要把 kubeconfig 和仓库 token 放进同一个 Secret 并给所有项目读**，Argo CD 的 `AppProject` 可以限制哪些仓库、哪些集群、哪些资源类型可用，生产环境应该按项目隔离。

**`CreateNamespace` 的取舍**。默认 Argo CD 不会创建不存在的命名空间。开 `CreateNamespace=true` 会顺带创建，但命名空间上的 ResourceQuota、LimitRange、NetworkPolicy 不会跟着创建，需要额外的 sync wave。

**同步顺序靠 sync-wave**。同一个 Application 里的资源默认并行 apply，如果 CRD 和 CR 同时提交，CR 会因为 CRD 还没建立而失败。用注解控制顺序：

```yaml
metadata:
  annotations:
    argocd.argoproj.io/sync-wave: "-1"
```

wave 值小的先执行，从 -5 到 +5。CRD 用 `-1`，CR 用 `0`，验证 Job 用 `1`。**wave 只能保证同一 wave 内的资源并行、跨 wave 的顺序串行**，同一 wave 内部还需要 hook 或依赖机制。

**Sync Hook 与资源清理**。`argocd.argoproj.io/hook: PreSync` 的 Job 在同步前运行，适合做数据库迁移。但 Hook 资源默认不会被删除，需要配 `hook-delete-policy: BeforeHookCreation` 或 `HookSucceeded`，否则 Job 会堆积成 OutOfSync 的来源。

**App of Apps 与 ApplicationSet 的取舍**。App of Apps 是用一个 Application 管理其他 Application，简单但难做批量；ApplicationSet 更适合多集群、多环境。两者混用时，App of Apps 的父应用不应该 `selfHeal`，否则手工调过的子应用会被覆盖。

**健康检查要针对 CRD 配置**。Argo CD 内置了常见资源的健康检查 Lua 脚本，自定义 CRD 默认视为 Healthy——即使它的 Pod 全挂了。要用 `resource.customizations.health` 配 Lua 脚本，或者在 CR 上写 `argocd.argoproj.io/hook` 之外的 status 字段。这一块不配，UI 上的「全绿」可能只是「看不出问题」。

## 参考资料

- OpenGitOps：GitOps Principles v1.0（opengitops.dev）
- Argo CD 官方文档：Architecture、Sync Phases and Waves、ApplicationSet
- Argo CD 官方文档：Diffing 与 ignoreDifferences、Resource Health
- Weaveworks 博客：A Guide to GitOps（2018）
