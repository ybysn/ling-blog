---
title: 十二要素应用：云原生应用的十二条准则
slug: twelve-factor-app
date: 2026-10-06
description: 逐条解读十二要素准则，说明每条背后的运维现实、对应做法与常见违反方式，以及今天还适用在哪里。
category: 云原生
tags: [云原生, 架构, 工程实践]
---

容器与环境变量太方便了，配置随手写进镜像，状态留在本地磁盘——这份清单在今天反而更容易被违反。它出自 Heroku 团队，目的是让应用能随时部署、横向扩容、跨平台迁移。这篇按原顺序逐条讲，重点放在违反之后会怎样。

## 为什么还需要这份清单

十二要素（The Twelve-Factor App）由 Heroku 的工程师在 2011 年总结，目标是让应用**天然适合部署在云平台上**：可随时部署、可横向扩容、可迁移，开发与生产环境尽量一致。十几年过去，容器和 Kubernetes 普及了，这十二条反而更容易被违反——因为镜像和环境变量太方便，随手就把配置写进镜像里。

它不是教条，而是一组「降低运维熵」的约束。下面按原文顺序逐条讲，重点放在**违反后会怎样**。

## 一、代码库：一份代码库，多个部署

一个应用对应一个 Git 仓库，同一份代码可以部署到开发、预发、生产多个环境，但**不同应用不能共享同一份代码**。共享代码的正确做法是抽成依赖包（库），通过版本号引入，而不是复制粘贴或做成同一个仓库里的多入口。

违反的后果：改动无法独立发布，A 应用的修改会牵连 B 应用的发布节奏。

## 二、依赖：显式声明并隔离

所有依赖必须在清单里写清楚并锁定版本，不能依赖「服务器上恰好装了」。

| 语言 | 声明文件 | 锁定文件 |
|---|---|---|
| Node.js | `package.json` | `package-lock.json` |
| Python | `pyproject.toml` | `poetry.lock` / `requirements.txt` |
| Go | `go.mod` | `go.sum` |
| Ruby | `Gemfile` | `Gemfile.lock` |

违反的典型：用系统自带的 Python 包、依赖 `curl`/`imagemagick` 这类系统工具却没写进 Dockerfile。容器化后依赖漂移会消失，因为镜像本身就把依赖封进去了——但前提是你别在构建时 `npm install` 而不锁版本。

## 三、配置：存在环境里

配置是**会随部署环境变化**的东西：数据库地址、第三方密钥、特性开关。判定标准很简单：这段代码能不能公开而不泄露任何凭据？不能，它就是配置。

```bash
# 好：从环境读取，缺失时快速失败
DATABASE_URL=postgres://user:pass@db:5432/app
REDIS_URL=redis://cache:6379/0
```

```python
import os

def get_config():
    missing = [k for k in ("DATABASE_URL", "REDIS_URL") if k not in os.environ]
    if missing:
        raise RuntimeError(f"missing env: {missing}")
    return {
        "database_url": os.environ["DATABASE_URL"],
        "redis_url": os.environ["REDIS_URL"],
    }
```

违反的形式：把配置写进代码常量、写进配置文件并提交、把配置文件打包进镜像。Kubernetes 里对应 ConfigMap 和 Secret，但注意 Secret 只是 base64 编码，不是加密，需要配合 RBAC 和加密存储（etcd encryption at rest）。

## 四、后端服务：当成附加资源

数据库、消息队列、缓存、SMTP，一律通过 URL 或连接串访问，**本地和线上的切换只改配置不改代码**。这条是第三条的延伸：不要写「如果是开发环境就连接本地 MySQL」这种分支判断。

违反的后果：某个服务想换云厂商，需要改代码。

## 五、构建、发布、运行：严格分离

- **构建**：把代码变成制品（编译、打包、`docker build`）。
- **发布**：把制品和环境配置结合，产生一次可回滚的部署。
- **运行**：启动进程提供服务。

三个阶段不能混：运行时不能改代码，不能热补丁，不能在生产机器上 `pip install`。这是不可变基础设施的前提，也是「同一个制品能原样晋升到生产」的保证。

## 六、进程：无状态、可随时重建

应用进程不应在本地内存或磁盘保存需要长期保留的状态。会话放 Redis 或签名的 Cookie，上传文件放对象存储。

违反的后果：无法水平扩容（请求打到没有会话的实例上）、实例重启丢数据。Kubernetes 的 Pod 会被随时驱逐、重启、迁移，有状态的东西必须外置。

## 七、端口绑定：通过端口对外提供服务

应用自己监听端口，不依赖外部注入的 Web 服务器（不要写死依赖 Apache 的 mod_php 这类运行方式）。

```bash
# 通过环境变量指定端口，默认 8080
PORT=${PORT:-8080} ./server
```

这条带来的直接好处是：任何一个实例都可以是入口，负载均衡只需要知道端口，不需要特殊的部署方式。

## 八、并发：通过进程模型横向扩展

用进程（或线程/协程）处理并发请求，用水平扩展处理更多负载。不要试图在单个进程里靠调大线程池撑住全部流量。Web 进程无状态之后，扩容就是改副本数。

## 九、易处置：快速启动、优雅关闭

- 启动快：几秒内起来，才能支撑快速扩缩容和滚动发布。
- 优雅关闭：收到 `SIGTERM` 后停止接收新请求，处理完在途请求再退出。

```python
import signal, sys

def shutdown(signum, frame):
    print("SIGTERM received, draining...")
    server.stop_accepting()
    server.wait_for_inflight(timeout=20)
    sys.exit(0)

signal.signal(signal.SIGTERM, shutdown)
```

Kubernetes 里要配合 `terminationGracePeriodSeconds` 和 `preStop` 钩子。常见坑是进程不处理 `SIGTERM`，被 `SIGKILL` 硬杀，用户看到 502。

## 十、开发/生产环境等价

尽量缩小三者差异：用同一套数据库引擎（本地用 SQLite、线上用 PostgreSQL 就是违反）、同一个依赖管理方式、同样的配置注入方式。差异越大，本地通过而线上失败的概率越高。

## 十一、日志：当作事件流

应用只管把日志写到 stdout，不负责路由、存储、归档。由运行平台收集到集中系统。

```bash
# 容器里不要这样
./app >> /var/log/app.log

# 应该这样
./app    # 日志打到 stdout，由 docker/k8s 的日志驱动收走
```

这样做的理由是可移植性：换一个平台不需要改日志配置。

## 十二、管理进程：一次性任务当进程跑

数据迁移、定时任务、一次性脚本，应该以**独立的一次性进程**运行，复用同一份代码库和同一套配置，而不是在 Web 进程里起线程跑定时任务。

```bash
# Kubernetes Job 跑一次数据迁移
kubectl create job migrate-v12 --image=registry.example.com/api:1.4.2 -- python -m app.migrate
```

在 Web 进程里跑定时任务的问题：多副本时会重复执行，重启时任务被打断，日志混在应用日志里。

## 一张自查表

| 要素 | 自查问题 | 违反信号 |
|---|---|---|
| 代码库 | 一个仓库对应一个应用？ | 多个应用共用一个仓库 |
| 依赖 | 依赖全部声明并锁定？ | 依赖系统预装工具 |
| 配置 | 换环境只改环境变量？ | 配置文件提交到仓库 |
| 后端服务 | 外部服务都通过 URL 访问？ | 代码里有环境分支 |
| 构建发布运行 | 运行时不改代码？ | 生产上打补丁 |
| 进程 | 无状态？ | 会话存在内存里 |
| 端口绑定 | 自己监听端口？ | 依赖外部注入 Web 容器 |
| 并发 | 靠副本扩容？ | 只调线程池 |
| 易处置 | 能优雅关闭？ | 被 SIGKILL 才退出 |
| 环境等价 | 本地与线上引擎一致？ | 本地 SQLite 线上 PG |
| 日志 | 写 stdout？ | 自己写文件、自己轮转 |
| 管理进程 | 一次性任务独立跑？ | Web 进程里的定时线程 |

## 参考资料

- The Twelve-Factor App 原文（12factor.net）
- Kubernetes 官方文档：Configuration Best Practices
- 《云原生模式》，Cornelia Davis
