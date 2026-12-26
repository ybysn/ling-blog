---
title: CI/CD 流水线设计：从提交到上线
slug: cicd-pipeline
date: 2026-11-28
description: 从提交、构建、测试、镜像到部署回滚，讲清流水线各阶段职责、制品与环境隔离，以及提速和常见卡点。
category: 云原生
tags: [CI/CD, DevOps, 工程实践]
---

如果部署时再编译一次，那么上线的那份二进制和测试时验证过的那份就已经不是同一个东西了——这条原则比挑哪个工具重要得多。要做的，是把从提交到生产的整段路变成一条可重复、可验证、也能退回去的链路：反馈要够快，制品要能原样流转，出事要在几分钟内退回上一个已知良好的状态。这一篇给出阶段划分和一份最小可用的 YAML 流水线定义，再谈制品与环境如何隔离、测试怎么分层、回滚与密钥怎么管，也点出那些看似在自动化、实则绕开了流水线的做法。

## 流水线到底在自动化什么

CI/CD 的本质是把「从代码到线上」这段路变成一条**可重复、可验证、可回滚**的自动化链路。它要解决三个问题：

1. 每次提交都要尽快知道「坏了没有」（CI）。
2. 通过验证的制品要能被**原样**送到任意环境（CD 的制品流转）。
3. 出问题时能在几分钟内回到上一个已知良好状态（回滚）。

如果只能记住一句话：**构建一次，处处部署同一个制品**。每次部署都重新构建，等于上线的东西和你测过的东西不是同一个。

## 阶段划分

| 阶段 | 做什么 | 失败时 | 典型耗时 |
|---|---|---|---|
| Lint / 静态检查 | 格式、类型、静态分析 | 立刻阻断 | 10s-1min |
| 单元测试 | 快速、无外部依赖的测试 | 阻断 | 1-3min |
| 构建 | 编译、打包、产出制品 | 阻断 | 1-5min |
| 镜像构建与推送 | 生成带唯一 tag 的镜像 | 阻断 | 1-3min |
| 集成测试 | 起依赖、跑接口测试 | 阻断 | 3-10min |
| 部署到测试环境 | 自动 | 阻断 | 1-3min |
| 部署到生产 | 人工确认或金丝雀 | 自动回滚 | 1-5min |
| 冒烟验证 | 关键路径检查 | 自动回滚 | 1min |

设计原则是**快反馈前置**：越便宜、越早能发现问题的检查越往前放。如果 lint 要 5 分钟、单测要 20 分钟，开发者就会开始绕过流水线。

## 一个最小的 GitHub Actions 示例

```yaml
name: ci

on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm test -- --runInBand

  build:
    needs: test
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v4
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          push: true
          tags: ghcr.io/${{ github.repository }}:${{ github.sha }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
```

关键点：镜像 tag 用 `github.sha`（提交哈希），而不是 `latest`。`latest` 不可追溯，也无法回滚到确定的版本。人可读的语义版本号可以另外打一个 tag 作为别名。

## 制品与环境的隔离

一份比较成熟的约定是：

- **构建产物只产生一次**，用不可变标识（commit sha 或构建号）命名。
- **环境差异只通过配置注入**（环境变量、ConfigMap、Secret），不通过重新构建区分。
- 镜像推进顺序是 `dev -> staging -> prod`，同一个 digest 逐级晋升。

```bash
# 查 digest，部署时锁 digest 而不是 tag
docker buildx imagetools inspect ghcr.io/example/web:1.4.2
kubectl set image deploy/web web=ghcr.io/example/web@sha256:0f7c...
```

用 digest 部署的好处是 tag 被覆盖也不会影响已部署的工作负载。

## 测试分层与流水线时间

经典的测试金字塔：单元测试最多、集成测试适量、端到端测试最少。在流水线里对应：

- 单测：每次 push 都跑，要求全量几分钟内完成。
- 集成测试：可以按目录拆分并行，用 docker compose 或 testcontainers 起真实依赖。
- E2E：只在合并到主干或合并前跑，用少量关键路径覆盖。

优化耗时的常见手段：

```yaml
strategy:
  matrix:
    shard: [1, 2, 3, 4]
steps:
  - run: npm test -- --shard=${{ matrix.shard }}/4
```

依赖缓存、构建缓存、并行分片是三个最有效的杠杆。不要靠删测试来提速。

## 部署策略与回滚

| 策略 | 做法 | 代价 |
|---|---|---|
| 滚动更新 | 逐批替换实例 | 新旧版本短暂共存，要求接口兼容 |
| 蓝绿 | 起一套新环境，切流量 | 双倍资源 |
| 金丝雀 | 先给 1%-5% 流量 | 需要指标和自动判断 |
| 特性开关 | 代码上线，功能关闭 | 需要开关管理，避免开关债 |

回滚必须被当成一等公民：流水线里应该保留上一个可用版本的引用，回滚命令要一行能敲出来。

```bash
kubectl rollout undo deploy/web
kubectl rollout status deploy/web --timeout=120s
```

数据库迁移是最难自动回滚的部分。实践上遵循「扩展-迁移-收缩」：先加新列（兼容旧代码），再切读写，最后删旧列。破坏性变更不要和代码发布放在同一次上线里。

## 流水线本身也要可观测

流水线挂了和线上挂了同样需要定位。把这几样记下来，排查会快很多：

- **每步耗时**：CI 平台的步骤时长趋势能直接暴露退化。某一步从 40 秒涨到 4 分钟，通常是缓存失效或依赖变多。
- **失败率与失败原因**：把失败按「编译错误 / 测试失败 / 环境超时 / 网络抖动」分类，占比最高的那类就是下一步要修的东西。
- **构建产物可追溯**：镜像 tag 与 commit sha 一一对应，能从线上运行的容器反查到是哪次提交、哪个 PR、谁合并的。

```bash
# 从运行中的 Pod 反查镜像与提交
kubectl get pod web-7d9c8f-abcde -o jsonpath='{.spec.containers[0].image}'
# 再到镜像仓库查该 tag 的 label
docker inspect ghcr.io/example/web:1.4.2 --format '{{json .Config.Labels}}'
```

构建时把 `org.opencontainers.image.revision` 之类的 OCI label 打进去，这条链路才闭合。

## 分支策略与流水线的配合

分支模型决定了流水线要跑哪些任务。常见两种：

| 模型 | 做法 | 流水线形态 |
|---|---|---|
| 主干开发 | 小步合并到 main，用特性开关控制可见性 | main 永远可发布，PR 上跑全量检查 |
| Git Flow | 长期存在 develop / release 分支 | 分支多，流水线配置容易重复 |

无论哪种，有两条规则值得坚持：

1. **合并前必须通过检查**：用分支保护规则把 lint、单测设为必需检查，不靠人自觉。
2. **只有主干能部署生产**：任何分支的代码想上线，先合并回主干，再走主干流水线。这样线上跑的代码一定在版本历史里有对应提交。

用路径过滤能省掉大量无效构建：只改文档就不必跑集成测试。

```yaml
on:
  pull_request:
    paths-ignore:
      - 'docs/**'
      - '**.md'
```

## 环境与密钥管理

流水线里最容易出事的就是密钥。几条硬性规则：

- **密钥只存在 CI 平台的 secret 存储里**，不进仓库，不写进 `.env` 提交，不打进镜像。
- **按环境隔离**：staging 的凭据不能操作生产，用不同的 service account 和最小权限策略。
- **用 OIDC 代替长期密钥**：GitHub Actions、GitLab CI 都支持用 OIDC 换取云厂商的临时凭证，比在仓库里存一把长期 AK/SK 安全得多。
- **PR 来的代码拿不到密钥**：`pull_request` 来自 fork 时不会注入 secrets，这是保护机制，别用 `pull_request_target` 随意绕过。
- **日志脱敏**：平台会自动屏蔽已注册的 secret 值，但拼接过或编码过的形式可能漏掉，别在脚本里 `echo $SECRET`。

```yaml
permissions:
  id-token: write        # 允许申请 OIDC token
  contents: read
steps:
  - uses: aws-actions/configure-aws-credentials@v4
    with:
      role-to-assume: arn:aws:iam::123456789012:role/ci-deploy
      aws-region: ap-east-1
```

环境本身也应可复现：用 Terraform 之类声明式工具管理测试环境，或者每次跑集成测试用 docker compose 现起一套，跑完销毁。手工维护的测试环境迟早会和代码脱节。

## 常见坑

- **在流水线里直接 `ssh` 到服务器拉代码**：绕过了制品流转，线上跑的是「当时拉到的代码」，不可复现。
- **密钥写进日志或命令参数**：CI 日志是公开的。用 secret 注入环境变量，并开启日志脱敏。
- **流水线偶发失败**：多半来自不稳定的外部依赖或共享测试数据。把测试数据隔离到每次运行独立创建，比加三次重试更有效。
- **只有构建没有校验**：镜像推上去但没人确认能否启动。部署后跑一次冒烟测试，能把大部分问题拦在发布前。
- **流水线过长没人看**：超过 15 分钟的反馈基本等于没有反馈。把慢步骤挪到 nightly 或 pre-merge 阶段。

## 参考资料

- GitHub Actions 官方文档：Workflow syntax、Caching dependencies
- Google Cloud：DevOps 技术能力成熟度模型（CI/CD 部分）
- 《持续交付：发布可靠软件的系统方法》，Jez Humble、David Farley
- Docker 官方文档：Build push action、Image digests
