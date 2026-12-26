---
title: 容器运行时：OCI、runc 与 containerd
slug: container-runtime-oci
date: 2026-10-19
description: 从 OCI 规范讲起，拆开 runc、containerd 与 CRI 三者的分工，说清一个容器到底是被谁真正创建起来的。
category: 云原生
tags: [容器运行时, containerd, OCI]
---

Pod 删掉了容器还在跑，或者容器起来了资源限制没生效，这类怪象多半不是配置写错，而是不清楚调用链上每一层的职责。真正动手建命名空间、写 cgroup 并拉起进程的是一个短命进程，它由常驻的管理进程临时 fork 出来，用完即退。这一篇拆开 CRI、containerd 与 OCI 运行时三层分工，讲清镜像的分层堆叠、沙箱与运行时类，并列出节点排障的高频坑。读完就能判断手上的问题该去问 kubelet、管理进程还是 crictl。

## 三层分工

「容器运行时」这个词在 Kubernetes 语境下指的东西一直在变，先把分工讲清楚：

| 组件 | 位置 | 职责 | 是否常驻 |
|---|---|---|---|
| kubelet | 节点代理 | 决定「该有哪些 Pod」，调用 CRI | 常驻 |
| CRI 运行时（containerd、CRI-O） | 节点 | 镜像管理、容器生命周期、沙箱管理 | 常驻 |
| OCI 运行时（runc、crun、runsc） | 节点 | 真正创建 namespace/cgroup 并 exec 进程 | 不常驻，每次创建容器时 fork |
| OCI 镜像规范 | 标准 | 镜像的层与配置格式 | 不是进程 |
| OCI 运行时规范 | 标准 | 容器创建/启动/删除的命令行接口与 `config.json` | 不是进程 |

关键的理解点是：**containerd 不创建容器，它调用 runc 来创建**。containerd 负责拉镜像、解层、准备 rootfs、生成 `config.json`，然后 fork 一个 runc 进程，把 `config.json` 交给它，runc 执行 `clone()`/`unshare()` 建立 namespace、写 cgroup、pivot_root 切根，最后 exec 容器进程并退出。runc 退出后，容器进程被 containerd 的 shim 进程托管（`containerd-shim-runc-v2`），这样即使 containerd 重启，容器也不会死。

这个设计的意义在于「职责分离」：负责「管理」的进程常驻，负责「创建」的进程短命。runc 一旦退出，它对宿主机的权限需求也随之消失，攻击面小了很多。

> Kubernetes 从 v1.24 起移除了 dockershim，kubelet 只能通过 CRI 与运行时对话。Docker 作为运行时需要通过 cri-dockerd 适配，这也是 v1.24 升级时最常见的破坏点。

## CRI：kubelet 与运行时的契约

CRI（Container Runtime Interface）是 gRPC 接口，定义两组服务：

- **RuntimeService**：Pod 沙箱与容器的增删改查（`RunPodSandbox`、`CreateContainer`、`StartContainer`、`StopContainer`、`RemoveContainer`）。
- **ImageService**：镜像的拉取、列出、删除（`PullImage`、`ListImages`、`ImageStatus`）。

Kubernetes 把 Pod 建模为「sandbox + 若干容器」。sandbox 是 pause 容器，它持有网络命名空间和 IPC 命名空间，业务容器加入它的命名空间。这个建模方式解释了为什么每个 Pod 里都有一个 `k8s_POD_*` 镜像的容器在跑——它就是 pause，通常只有几百 KB。

`crictl` 是 CRI 的命令行客户端，是节点上排障的主要工具。它比 `docker` 命令更贴近 kubelet 的视角：

```bash
crictl info                          # 运行时配置与状态
crictl pods                          # 看沙箱，比 kubectl get pod 更底层
crictl ps -a                         # 看容器，含已退出的
crictl images                        # 本地镜像
crictl inspect <container-id> | jq .info.runtimeSpec.process.args
crictl logs <container-id>
crictl stats                         # 容器资源用量
```

`crictl` 默认连 `unix:///var/run/containerd/containerd.sock`，如果连不上，先检查 `/etc/crictl.yaml` 里的 `runtime-endpoint`。在 v1.24 之后，节点上往往已经没装 Docker，`crictl` 是唯一可用的排查手段。

> `crictl` 与 `docker` 是两套互不相通的视角。用 `docker ps` 看不到 kubelet 创建的容器，用 `crictl` 也看不到手工 `docker run` 的容器。节点上排查 Pod 一律用 `crictl`，它看到的就是 kubelet 看到的东西。

## OCI 镜像规范：层的堆叠

OCI 镜像由 manifest、config 和一组层（layer）组成。每层是一个 tar 包，config 里记录每层的 digest、历史命令、环境变量、启动参数。

```text
Image Manifest
├── config: sha256:9b2a...  → 环境变量、Entrypoint、Cmd、DiffID
└── layers: [sha256:1a3f..., sha256:4c8e..., sha256:7f21...]
```

层是**只读的**，容器启动时在之上叠一层可写层（overlayfs 的 upperdir）。这个模型带来两个后果：镜像可以共享基础层，节省存储与拉取时间；容器里的写操作落在可写层，容器删除后数据消失。

镜像的 digest 是内容寻址的，`image:tag` 只是一个可变的指针。**生产环境应该用 digest 固定镜像**（`registry.example.com/web@sha256:...`），否则同一个 tag 在不同时间拉到的内容可能不同，`kubectl rollout undo` 也不能保证回到同一个二进制。

OCI 运行时规范的接口很具体，就是一个命令行程序加一个 `config.json`：

```bash
# 手工走一遍 runc 的生命周期（需要在 rootfs 已准备好的 bundle 目录里）
runc spec                 # 生成默认 config.json
runc run mycontainer      # 创建并启动，进程结束才返回
runc list                 # 看当前由 runc 管理的容器
runc state mycontainer
runc kill mycontainer KILL
runc delete mycontainer
```

`config.json` 里的字段对应容器的一切：`process.args`、`process.env`、`root.path`、`mounts`、`linux.namespaces`、`linux.resources`（cgroup 限制）、`linux.seccomp`。看一个容器的 `config.json` 就能知道它到底被给了哪些权限，这比看 Dockerfile 更接近事实。

## 沙箱与运行时类

Kubernetes 的 `RuntimeClass` 允许为不同 Pod 选择不同的运行时。这对多租户和安全敏感场景很有用：

```yaml
apiVersion: node.k8s.io/v1
kind: RuntimeClass
metadata:
  name: gvisor
handler: runsc
overhead:
  podFixed:
    cpu: 100m
    memory: 64Mi
scheduling:
  nodeSelector:
    sandbox: gvisor
---
apiVersion: v1
kind: Pod
metadata:
  name: untrusted
spec:
  runtimeClassName: gvisor
  containers:
    - name: app
      image: registry.example.com/app:1.2.0
```

`handler` 必须与节点上 CRI 配置里的 runtime handler 名称一致（containerd 的 `/etc/containerd/config.toml` 里 `[plugins."io.containerd.grpc.v1.cri".containerd.runtimes.runsc]`）。`overhead` 会被调度器计入资源开销，没有它的话，gVisor 的额外内存消耗会打破 requests/limits 的核算。

运行时类的取舍很清晰：

| 运行时 | 隔离机制 | 性能开销 | 兼容性 |
|---|---|---|---|
| runc | namespace + cgroup | 几乎为零 | 全部 |
| gVisor (runsc) | 用户态内核拦截系统调用 | 系统调用密集场景明显变慢 | 部分 syscall 不支持 |
| Kata Containers | 轻量虚拟机 | 启动慢、内存开销大 | 需要嵌套虚拟化支持 |

**不要给所有 Pod 默认套 gVisor**。它的系统调用兼容层会让某些库（需要特定 ioctl、`/proc` 特殊文件）直接崩溃，而且编译、IO 密集任务的性能下降可能超过一半。正确用法是只对运行不可信代码的 Pod 使用。

## 常见坑

**镜像解压与快照的存储放大**。一个 1 GB 的镜像，在节点上可能占 1.5 到 2 GB：压缩层、解压后的快照、以及容器可写层各占一份。节点磁盘规划要按「镜像大小 × 2.5 × 预期镜像数」估算。overlayfs 的 `upperdir` 在容器写入大文件时会迅速膨胀，`crictl stats` 看到的 `writableLayer` 就是这个值。

**`crictl` 删容器不会同步 Kubernetes 状态**。用 `crictl rm` 手工删掉一个容器，kubelet 会在下一轮 sync 时发现并重建它，Pod 的 `restartCount` 加一。反过来，`kubectl delete pod` 之后容器还在，说明 kubelet 到 CRI 的调用卡住了，通常伴随 `FailedKillPod` 事件，要查 containerd 的日志而不是 kubelet 的。

**镜像拉取超时不是网络问题就是认证问题**。先 `crictl pull` 复现，再 `curl -v https://<registry>/v2/` 看 TLS 与 401。私有仓库的 CA 证书要放到 `/etc/containerd/certs.d/<registry>/hosts.toml`（containerd 1.5+ 的 hosts 配置方式），直接放系统信任库对 containerd 不一定生效，这一点和 Docker 的行为不同。

**pause 镜像拉不到，整个节点起不了 Pod**。sandbox 镜像由 kubelet 的 `--pod-infra-container-image` 或 CRI 配置决定。离线环境里必须提前把 pause 镜像导入，否则报 `failed to create pod sandbox: rpc error: code = Unknown desc = failed to get sandbox image`。containerd 1.7 起默认 sandbox 镜像是 `registry.k8s.io/pause:3.9`，与 v1.27 的 kubeadm 一致。

**镜像拉取凭据的传递路径**。`imagePullSecrets` 是交给 CRI 的，但 containerd 需要把它配置成 `cri` 插件的 credential 支持，或使用节点级的 `/var/lib/kubelet/config.json`。节点上手工 `crictl pull` 成功、但 Pod 拉不动，通常是这个路径问题。

**`ErrImagePull` 与 `ImagePullBackOff` 不是一回事**。前者是首次拉取失败，后者是失败后的指数退避重试。看 `kubectl describe pod` 的 Events 拿具体错误（401、404、TLS 证书错误各不相同），然后 `crictl pull` 复现。

**containerd 的 cgroup driver 必须与 kubelet 一致**。kubelet 默认是 `systemd`（v1.24 起），containerd 的 `SystemdCgroup` 如果还是 `false`，会出现容器起来了但资源限制不生效，或者报 `failed to create containerd task: cgroup ... not found`。这是手装集群的高频坑。

**`/var/lib/containerd` 磁盘涨满**。镜像和快照都在这里，默认不做 GC 之外的限制。设置 `discard_unpacked_layers` 和 kubelet 的 `imageGCHighThresholdPercent` / `imageGCLowThresholdPercent`（默认 85/80）来控制，否则节点会因为磁盘压力驱逐 Pod，而 `kubectl describe node` 里显示的是 `DiskPressure`。

**在容器里跑 `systemd` 或嵌套容器**。需要 `--privileged` 或手工挂载 cgroup 与 `/sys/fs/cgroup`，安全性代价很大。能用 init 进程加 PID 1 处理信号的方案就不要用 systemd，实在需要就限定在构建、CI 这类短命容器里。

## 参考资料

- OCI 官方规范：Runtime Specification v1.1.0、Image Specification v1.1.0（opencontainers.org）
- Kubernetes 官方文档：Container Runtimes、CRI、RuntimeClass
- containerd 官方文档：CRI 插件配置、containerd-shim 架构
- Kubernetes v1.24 Release Notes：移除 dockershim
