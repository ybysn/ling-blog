---
title: Helm 与 Kustomize：配置管理两条路
slug: helm-and-kustomize
date: 2026-10-24
description: 对比 Helm 的模板渲染与 Kustomize 的无模板覆盖，讲清各自的适用边界、组合方式与常见踩坑点。
category: 云原生
tags: [Helm, Kustomize, Kubernetes]
---

同一套清单放进三套环境，往往只差几个参数：副本数、镜像 tag、配额、域名——社区为此长出了两条路：Helm 靠模板渲染加值文件，Kustomize 靠声明式 patch 叠加，产物都是 YAML。两者并不互相替代：前者擅长分发与参数化通用组件，后者擅长给已有清单做环境差异化。这篇讲 Chart 与 Release 的概念、base 与 overlay 的目录组织，以及混用时的推荐结构。

## 同一个问题的两种解法

把一份 Kubernetes 清单部署到 dev、staging、prod 三个环境，差异通常只有副本数、镜像 tag、资源配额、域名这几项。怎么表达这些差异，社区演化出两条路：

| 维度 | Helm | Kustomize |
|---|---|---|
| 核心机制 | Go template 渲染 + 值文件 | 声明式 patch 叠加 |
| 产物 | 渲染后的 YAML | 渲染后的 YAML |
| 是否需要模板语法 | 需要（`{{ }}`、`if`、`range`） | 不需要，纯 YAML |
| 版本管理 | 有 Release 概念，可 `rollback` | 无状态，没有 Release 记录 |
| 依赖管理 | `Chart.yaml` 的 dependencies | 无原生依赖，靠目录组织 |
| 分发 | Chart 仓库，可被他人复用 | 一般随应用仓库走 |
| 学习曲线 | 高（要会 Go template 和内置函数） | 低 |

Kustomize 从 kubectl v1.14 起内置，`kubectl apply -k` 直接可用，这是它最低的门槛。Helm 是独立二进制，v3 起去掉了 Tiller，不再需要集群内组件。

> 两者不是替代关系。Helm 擅长「分发和参数化一个通用组件」，Kustomize 擅长「对已有清单做环境差异化」。真实项目里常见的组合是：用 Helm 装第三方组件（Prometheus、Ingress Controller），用 Kustomize 管理自己的应用。

## Helm：模板、值、Release

Helm 的最小单元是 Chart，目录结构固定：

```text
mychart/
├── Chart.yaml          # 名称、版本、依赖
├── values.yaml         # 默认值
├── templates/
│   ├── deployment.yaml
│   ├── service.yaml
│   └── _helpers.tpl    # 可复用的命名模板
└── charts/             # 打包的子 chart
```

`Chart.yaml` 里 `version` 是 Chart 自身的版本，`appVersion` 是被部署应用的版本，两者独立演进：

```yaml
apiVersion: v2
name: web
description: 一个示例 Web 服务
type: application
version: 0.3.2
appVersion: "1.4.2"
dependencies:
  - name: redis
    version: 19.6.x
    repository: https://charts.bitnami.com/bitnami
    condition: redis.enabled
```

模板里用 `.Values` 读值，用 `.Release` 读发布信息。几个内置对象必须熟：

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "web.fullname" . }}
  labels:
    app.kubernetes.io/name: {{ .Chart.Name }}
    app.kubernetes.io/instance: {{ .Release.Name }}
    app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      app.kubernetes.io/name: {{ .Chart.Name }}
      app.kubernetes.io/instance: {{ .Release.Name }}
  template:
    metadata:
      labels:
        app.kubernetes.io/name: {{ .Chart.Name }}
        app.kubernetes.io/instance: {{ .Release.Name }}
    spec:
      containers:
        - name: web
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
          imagePullPolicy: {{ .Values.image.pullPolicy }}
          resources:
            {{- toYaml .Values.resources | nindent 12 }}
```

`include "web.fullname" .` 调用 `_helpers.tpl` 里定义的命名模板，这是避免名称冲突的标准做法。`toYaml` 把 map 转成 YAML，`nindent 12` 转行并缩进 12 格，两者配合是 Helm 里最常见的缩进写法。缩进错了渲染出的 YAML 会直接不合法，`helm template` 就是用来干这个的。

Helm 的 Release 记录存在 Secret 里（v3 默认，键名 `sh.helm.release.v1.<name>.v<revision>`），所以升级、回滚都有历史：

```bash
# 渲染但不部署，先看产物对不对
helm template web ./mychart -f values-prod.yaml > /tmp/rendered.yaml

# 差异预览（需要 helm-diff 插件）
helm diff upgrade web ./mychart -f values-prod.yaml

helm upgrade --install web ./mychart -n prod -f values-prod.yaml --atomic --timeout 5m
helm history web -n prod
helm rollback web 3 -n prod
```

`--atomic` 很值得默认加上：升级失败会自动回滚。`--install` 让 `upgrade` 在 Release 不存在时创建它，配合 CI 使用最方便。

值的优先级从低到高是：Chart 里的 `values.yaml` → `-f values.yaml` → `--set`。`--set` 会覆盖 `-f`，且会按点号拆键、按逗号拆数组，用来传复杂结构很危险。`--set-string` 强制按字符串解析，处理版本号 `1.4.2` 或布尔字面量 `"true"` 时能避免被解析成数字或布尔。生产环境优先用 `-f`，把 `--set` 留给临时调试。

## Kustomize：base 与 overlay

Kustomize 的思路是「保留完整的基准清单，只描述差异」。目录结构如下：

```text
kustomize/
├── base/
│   ├── kustomization.yaml
│   ├── deployment.yaml
│   └── service.yaml
└── overlays/
    ├── staging/
    │   ├── kustomization.yaml
    │   └── patch-replicas.yaml
    └── prod/
        ├── kustomization.yaml
        └── patch-replicas.yaml
```

base 的 `kustomization.yaml` 列出资源清单，overlay 引用 base 并叠加 patch：

```yaml
# overlays/prod/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: prod
nameSuffix: -prod
commonLabels:
  env: prod
resources:
  - ../../base
images:
  - name: registry.example.com/web
    newTag: 1.4.2
replicas:
  - name: web
    count: 6
patches:
  - path: patch-resources.yaml
```

对应的 patch 文件用 strategic merge patch 语法，只写要改的字段：

```yaml
# overlays/prod/patch-resources.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  template:
    spec:
      containers:
        - name: web
          resources:
            limits:
              cpu: "2"
              memory: 2Gi
            requests:
              cpu: 500m
              memory: 512Mi
```

Kustomize 的关键特性是**它能理解 Kubernetes 的资源结构**，所以会做联动改名：`namePrefix`、`nameSuffix` 会同时改 Deployment 名字、Service 的 selector、Deployment 的 label、Ingress 的 backend service 名。这是它比「用 sed 替换」可靠的地方。

`commonLabels` 从 Kustomize v5.0 起被标记为废弃，改用 `labels` 并显式指定 `includeSelectors`：

```yaml
labels:
  - pairs:
      env: prod
    includeSelectors: false
```

`includeSelectors: true` 会把标签写进 `spec.selector.matchLabels`，而 selector 在 Deployment 创建后**不可修改**，对已存在的资源 `kubectl apply` 会直接报错。升级集群或用新版 Kustomize 时遇到这个报错，多半就是这个原因。

```bash
# 渲染，不提交到集群
kubectl kustomize overlays/prod
kubectl apply -k overlays/prod
kubectl diff -k overlays/prod
```

`patches` 之外还有两个常用的生成器字段。`configMapGenerator` 和 `secretGenerator` 会从文件或字面量生成 ConfigMap/Secret，并在名字后面追加内容哈希。哈希后缀的好处是：配置一改，名字就变，引用它的 Pod 会被触发滚动更新，正好补上了「改 ConfigMap 不生效」这个坑。代价是名字不可预测，引用方必须通过 `kustomization.yaml` 里的引用机制而不是硬编码名字。

```yaml
configMapGenerator:
  - name: web-config
    files:
      - config/application.yaml
    literals:
      - LOG_LEVEL=info
generatorOptions:
  disableNameSuffixHash: false
```

## 取舍：什么时候用哪个

判断依据可以简化成三个问题。

**这份清单要被别人复用吗？** 如果是要给社区或跨团队复用的通用组件（比如一个带多种配置开关的 Ingress Controller），用 Helm。它需要参数化、需要版本号、需要仓库分发。如果只是自己团队的应用，用 Kustomize 更省事。

**配置项的数量和复杂度？** Helm 的值文件会随着 chart 复杂化变成几百行，而且很多开关最终只影响一个 `if`。Kustomize 的 patch 是「你写什么就改什么」，没有隐藏逻辑，diff 可读性更好。代价是当差异点很多时，patch 文件也会变多，且 base 的改动会传播到所有 overlay，需要小心。

**需要回滚能力吗？** Helm 有 Release 历史和 `rollback`。但要注意：**`helm rollback` 只回退 Kubernetes 对象，不回退数据库结构、ConfigMap 里被外部改过的值、以及 PVC 数据**。真正的回滚能力仍然来自「镜像版本可回溯」和「配置在 Git 里可回溯」。Kustomize 本身没有回滚概念，它依赖 Git 的 `git revert`——这其实更本质，因为 Git 历史里包含所有环境的差异。

> 两者的共同前提是：清单必须在 Git 里，且集群状态由清单推导出来。缺少这个前提，用哪个工具都会退化成手工 `kubectl apply`。

## 组合使用时的推荐结构

一个常见的落地结构是把第三方组件和自研应用分开管理：

```text
deploy/
├── thirdparty/                # 用 Helm，版本锁定在 Chart.yaml 里
│   └── values/                # 每个组件的 prod / staging 值文件
└── apps/                      # 用 Kustomize
    ├── base/
    └── overlays/{staging,prod}/
```

Helm 侧把第三方 chart 的渲染结果固定下来，用 `helm pull --untar` 把 chart 放进仓库，避免上游更新悄悄改变行为。Kustomize 侧把自研应用的 base 与 overlay 分开，镜像 tag 只在 overlay 里出现。

如果确实需要「Kustomize 改 Helm 渲染结果」，官方支持的方式是用 `helm template` 生成清单，再用 Kustomize 引用这个目录。但要注意 Kustomize 不会帮你处理 Helm 的 values 覆盖，两者叠加后 diff 结果很难读。更常见的做法是反过来：让 Helm chart 支持一个「外部 values 文件」，把环境差异全部收进值文件里，而不是两套工具各改一半。

## 常见坑

**Helm 的 `helm template` 和实际部署有差异**。`helm template` 不连集群，`.Capabilities` 里的 Kubernetes 版本是硬编码的默认值。如果模板里用 `.Capabilities.APIVersions.Has` 判断 CRD 是否存在，本地渲染结果会与集群里不同。用 `helm template --api-versions` 显式指定，或者直接在测试集群上 `helm diff`。

**`values.yaml` 里的布尔与数字被误解析**。`tag: 1.4` 会被当成数字 1.4，渲染成 `image: web:1.4` 恰好还行，但 `tag: 1.10` 会变成 `1.1`。永远给 tag 加引号，或者用 `| quote`。

**Kustomize 的 patch 目标找不到**。`patches` 里的 `metadata.name` 必须与 base 里的完全一致，而如果 overlay 用了 `nameSuffix`，patch 匹配的是**改名之前**的名字。加 `nameSuffix` 后 patch 不生效，是最常见的困惑。

**`kubectl apply -k` 与 `kubectl apply -f` 混用同一批资源**。前者会在对象上写 `kubectl.kubernetes.io/last-applied-configuration` 注解，两者混用会让 diff 结果跳动，还会互相覆盖字段。同一个应用固定用一种方式。

**Helm 升级 CRD 不会自动更新**。`crds/` 目录下的 CRD 只在 `helm install` 时安装，`helm upgrade` 会跳过。升级 Prometheus Operator、cert-manager 这类带 CRD 的 chart 时，必须手工 `kubectl apply -f crds/`，否则新版本的 CRD schema 缺失，出现「字段被静默丢弃」的现象。

## 参考资料

- Helm 官方文档：Charts、Values Files、Release Management（helm.sh/docs/）
- Kustomize 官方文档：Bases and Overlays、kustomization.yaml 字段参考（kubectl.docs.kubernetes.io）
- Kubernetes 官方文档：Declarative Management of Kubernetes Objects Using Kustomize
- Helm v3 变更说明：移除 Tiller、Release 存储改为 Secret
