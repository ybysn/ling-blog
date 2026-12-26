---
title: Docker 镜像分层与构建缓存：为什么你的 Dockerfile 越写越慢
slug: docker-image-layers
date: 2026-12-12
description: 从联合文件系统讲起，解释镜像分层的原理、构建缓存的命中规则，以及如何通过调整指令顺序、多阶段构建把镜像体积和构建时间同时压下来。
category: 操作系统
tags: [Docker, 容器, 镜像, 工程实践]
seeAlso: [container-runtime-oci, namespace-and-cgroup, twelve-factor-app, kubernetes-core-concepts]
aliases: [Docker 镜像, 分层存储, UnionFS]
---

一个项目的 Dockerfile，只把 COPY 与 RUN 的先后调换一下，构建就能从每次全量重来变成稳定命中缓存；反过来，明明只改了一行代码，依赖却重装一遍。镜像分层与构建缓存解释的正是这类现象。这篇从联合文件系统讲起，说明层如何叠加与复用、缓存键由什么构成、为什么 RUN 看不见的输入会让缓存失效，再用多阶段构建与体积优化把镜像瘦下来，并整理出几个常见误区。

## 镜像不是一个大文件

Docker 镜像由**只读层**叠加而成，容器运行时在最上面加一个可写层。底层依赖联合文件系统（overlay2、aufs 等），让多个层看起来像一个完整的根文件系统。

每一条会修改文件系统的 Dockerfile 指令都会产生新的一层：

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
CMD ["node", "server.js"]
```

上面对应约 6 层。层是**只读且可复用**的：如果两条指令产生的内容完全一致，Docker 会直接复用缓存。

严格来说不是每条指令都产层：`WORKDIR`、`ENV`、`EXPOSE`、`CMD`、`LABEL` 这类只改元数据的指令不产生文件系统层，它们被记录在镜像配置（config json）里。真正产层的是 `RUN`、`COPY`、`ADD` 这三类——所以下面讲缓存时，重点也都在这三条上。

联合文件系统的工作方式可以用 overlay2 的术语讲清楚：最底下的层叫 `lowerdir`，最上面可写的叫 `upperdir`，合并后的视图叫 `merged`。读文件时自顶向下找第一个命中的层；写文件时触发 **copy-up**——把文件从下层复制到上层再改。这意味着修改一个大文件（比如日志）会有一次完整的复制开销，也意味着下层的文件永远删不掉，只能在白名单里记一条「这个路径被删了」。

## 镜像、层与容器的关系

| 概念 | 是什么 | 可变性 |
|---|---|---|
| 镜像（image） | 一组只读层 + 一份配置 JSON，用 digest 唯一标识 | 不可变 |
| 层（layer） | 一次 `RUN`/`COPY`/`ADD` 产生的文件系统变更集 | 不可变 |
| 容器（container） | 镜像层之上加一个可写层，加上进程、网络、命名空间 | 可写层可变 |
| 镜像 ID / digest | 配置的哈希 / 整个清单的哈希 | 内容寻址 |
| 标签（tag） | 指向某个镜像 ID 的可变别名 | 可移动 |

这里有个容易踩的点：**tag 是可变的，digest 才是不变的**。CI 里写 `FROM node:20-alpine`，某天上游重新打了这个 tag，你的构建结果就可能变。生产环境要可复现，应该锁 digest：

```dockerfile
FROM node:20-alpine@sha256:2f2b1c1d3e0a5f6c8b9d7e4a1c2b3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c
```

## 缓存命中规则

关键规则只有一条：**某一层的输入变了，它和它之后的所有层都会失效**。

```dockerfile
COPY . .
RUN npm ci
```

上面这个顺序每次改代码都会让 `npm ci` 重跑；把顺序换一下，依赖清单没变时依赖安装就能走缓存：

```dockerfile
COPY package*.json ./
RUN npm ci
COPY . .
```

`COPY . .` 会把源码变动传导进缓存键，所以依赖安装必须放在复制源码**之前**。

缓存键的构成值得说清楚：对 `RUN` 而言，键是「父层的哈希 + 命令字符串」，注意**命令字符串是字面比较**，所以 `RUN apt-get install -y curl` 和 `RUN apt-get install -y  curl`（多一个空格）是两个不同的缓存键。`RUN` 的缓存**不会**检查命令实际读到的文件是否变化——这是最反直觉的一点：

```dockerfile
COPY app.py /app/app.py
RUN python /app/check.py   # 这里读取了 app.py，但 app.py 变了它也不失效
```

如果 `app.py` 在 `COPY` 之后被改动，`COPY` 那一层的缓存键变了，`RUN` 因为父层变了自然也跟着失效；但如果 `RUN` 依赖的是**构建上下文之外的输入**（网络下载、宿主机挂载、前一步生成的产物），缓存就无法感知。解决办法是显式打断缓存。

`.dockerignore` 同样重要，否则 `node_modules`、`.git`、日志文件都会进构建上下文，既拖慢传输又让缓存失效：

```
node_modules
.git
.next
*.log
.env*
```

`.dockerignore` 的作用是双重的：一是缩小发送给 daemon 的上下文体积（BuildKit 下尤其明显），二是**保证缓存键稳定**——`COPY . .` 的缓存键是整个上下文的校验和，如果上下文里有 `.git/index` 这种天天变的文件，缓存几乎永远不命中。

打断缓存有三种常用手法。

第一种，加一个无效参数——每次构建时给它换个值，这一层和之后所有层的缓存就都失效：

```dockerfile
ARG CACHEBUST=1
RUN ./fetch-data.sh
```

第二种，用 BuildKit 的 `--no-cache-filter`，只让某个阶段不走缓存，最干净：

```bash
docker build --no-cache-filter=fetcher .
```

第三种，在 `RUN` 里回显时间戳，强制该层每次失效，最简单但每次都会重跑：

```dockerfile
RUN date +%s > /tmp/build-ts && ./fetch-data.sh
```

第二种要求 Dockerfile 顶部写 `#syntax=docker/dockerfile:1`，并且那个阶段要有名字（`FROM ... AS fetcher`）。

## 多阶段构建：把编译工具留在门外

前端/后端构建往往需要完整的编译器，但运行时不需要。多阶段构建用 `AS` 给阶段命名，只把产物拷进最终镜像：

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=builder /app/dist /usr/share/nginx/html
```

前半段是构建阶段（`AS builder`），后半段是运行阶段。运行阶段只拿 `dist` 这一个产物。

这样最终镜像只有 Nginx + 静态文件，通常从数百 MB 降到几十 MB。

多阶段还有两个好处常被忽略：一是**阶段可以并行**，BuildKit 会按依赖图并行构建互相独立的阶段；二是**中间阶段的层不会进最终镜像**，所以构建缓存存在本地，但推送到 registry 的只有最终镜像的层。要按需保留某个阶段用于调试，可以：

```bash
docker build --target builder -t my-app:builder .
```

这样只构建到 `builder` 阶段，方便进容器里看编译产物为什么不对。

## 构建参数与秘密信息

`ARG` 和 `ENV` 都不是秘密安全的地方，区别只在于可见性：

| 方式 | 构建时可用 | 运行时可见 | 是否安全 |
|---|---|---|---|
| `ARG` | 是 | 否（不进镜像配置） | 不安全，`docker history` 能看到 |
| `ENV` | 是 | 是 | 不安全，`docker inspect` 能看到 |
| 多阶段复制 | 只在构建阶段存在 | 否 | 相对安全（丢弃中间层） |
| BuildKit secret | 是 | 否 | 安全，不落盘 |

用 `ARG` 传密码，值会出现在镜像的构建历史里，任何人都能用 `docker history --no-trunc` 读出来。正确做法是 secret 挂载：

```dockerfile
#syntax=docker/dockerfile:1
RUN --mount=type=secret,id=npm_token \
    NPM_TOKEN=$(cat /run/secrets/npm_token) npm ci --omit=dev
```

```bash
docker build --secret id=npm_token,src=$HOME/.npmrc .
```

秘密只在这个 `RUN` 执行期间以文件形式挂载，既不进层，也不留在最终镜像里。

## 体积优化的几个抓手

1. **选小基础镜像**：`alpine`、`distroless`、`slim` 按需选择。
2. **合并 RUN 并清理缓存**：

```dockerfile
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/*
```

   清理必须和安装写在同一层，否则被删的文件仍然存在于上一层里。

3. **不要在镜像里留构建工具**：多阶段构建解决。
4. **用 `.dockerignore` 缩小上下文**。

再加两条实操中很有效的：

- **用 `--squash` 合并层**：层数多本身不是问题，但每层都有元数据开销，`docker history` 里也能看到每层残留了什么，合并后干净。注意 `--squash` 是 daemon 的实验特性（需要开 experimental），而且会破坏缓存复用，只适合最终发布镜像。
- **删掉包管理器的缓存目录**：`pip` 的 `~/.cache/pip`、`npm` 的 `~/.npm`、`go` 的 `GOPATH/pkg/mod` 都可能是几十上百 MB。用 `pip install --no-cache-dir`、`npm ci` 后 `npm cache clean --force`（或在同一层 `rm -rf ~/.npm`）。

诊断体积该从哪儿减，最直接的办法是逐层看：

```bash
docker history --no-trunc --format 'table {{.Size}}\t{{.CreatedBy}}' my-image:latest
```

找出最大的那一层，回到对应的 Dockerfile 指令去看它为什么这么大。如果最大层是一条 `RUN` 里装的包，通常说明装完没清理；如果最大层是 `COPY . .`，说明 `.dockerignore` 没配好。

## 查看与清理

```bash
docker image ls                 # 查看镜像大小
docker history my-image:latest  # 逐层查看每层大小与指令
docker build --no-cache -t my-image .   # 强制不走缓存
docker system df                # 磁盘占用总览
```

再补几条日常会用到的：

```bash
docker build --progress=plain -t my-image .        # 看完整构建日志，定位哪层慢
docker image ls --filter dangling=true             # 找悬空镜像
docker builder prune --filter until=168h           # 只清理一周前的构建缓存
docker scout quickview my-image:latest             # 顺便看一眼基础镜像的漏洞
```

排查「构建变慢」的常规顺序：`--progress=plain` 看每步耗时，找到最慢的一层；看它是不是在装包、下载依赖、或者压缩文件；确认这一层的缓存有没有被上游的 `COPY` 或 `ARG` 意外打断；确认 BuildKit 有没有启用（`docker buildx ls`）。如果 `RUN` 每次都在重装依赖，九成是 `COPY . .` 排在前面，或者上下文中混进了不该有的文件。

## 常见误区

- **以为 `RUN rm` 能减小镜像**：删除操作只发生在当前层，上一层的内容还在，镜像总体积不变。
- **把密钥写进构建参数或 ENV**：`docker history` 能看到，应该用 BuildKit 的 secret 挂载。
- **把数据写进容器可写层**：容器删除数据就没了，应该用 volume 或 bind mount。
- **以为「层数少 = 镜像小」**：层数只影响元数据开销，体积由各层内容之和决定。把十条无关命令塞进一个 `RUN` 反而破坏了缓存复用，改一行就要重跑全部。
- **把 `RUN apt-get update` 单独成层**：下次构建时 `update` 走缓存，装包时用的是旧的包索引，可能装不上或装到有漏洞的版本。`update` 和 `install` 必须同层。
- **用 `latest` 标签做基础镜像**：不可复现，回滚时可能发现行为变了。锁 digest 或者用明确版本号。

## 参考资料

- Docker 官方文档：About images、About storage drivers
- Docker 官方文档：Multi-stage builds
- BuildKit 文档：Build secrets
- Docker 官方文档：overlay2 storage driver
