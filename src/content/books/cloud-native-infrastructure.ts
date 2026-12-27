import type { Book } from '@/lib/books';

/** 《云原生基础设施》：声明式资源、控制循环与可观测的交付过程。 */
export const cloudNativeInfrastructureBook: Book = {
  slug: 'cloud-native-infrastructure',
  title: '云原生基础设施',
  subtitle: '容器、Kubernetes 与声明式交付：从工作负载到持续运行的平台',
  category: '云原生',
  audience:
    '适合熟悉 Linux、计算机网络和基本后端部署的读者。建议先读应用与容器基础，再进入 Kubernetes 的计算、网络和存储；配置与交付部分要求理解声明式资源及版本控制。示例以公开的 Kubernetes、OCI 和 OpenTelemetry 语义为基础。',
  preface: [
    '云原生基础设施把应用运行所需的计算、网络、存储与发布过程组织为可声明、可观测和可自动调节的系统。容器提供打包与隔离的接口，编排系统维持期望状态，交付系统把经过审查的配置和制品送入环境。三者不能相互替代。',
    '本书先讨论应用契约和 OCI 运行时，再进入 Kubernetes 对象、调度、网络、存储与伸缩，随后介绍配置、流水线和 GitOps，最后讨论观测与成本。学习重点是控制循环及组件之间的契约，而不是记忆命令；一个对象被创建，并不等于工作负载已经可用。',
    '声明式系统也有现实约束：集群状态可能滞后，资源请求可能影响调度，指标基数会影响观测成本，基础设施状态文件则涉及真实资源的生命周期。本书区分规范语义、具体发行版和平台策略，避免把某次部署中的现象当成 Kubernetes 的普遍保证。',
  ],
  references: [
    { title: 'Kubernetes Documentation', author: 'Kubernetes 社区', note: '工作负载、调度、网络、存储和自动伸缩的官方文档' },
    { title: 'Open Container Initiative Specifications', author: 'Open Container Initiative', note: '镜像、运行时与分发的开放规范' },
    { title: 'The Twelve-Factor App', author: 'Adam Wiggins 等', note: '云应用配置、进程、构建与运行的方法论' },
    { title: 'Site Reliability Engineering', author: 'Google SRE 团队', note: '服务可靠性、监控与工程运行的公开在线书' },
    { title: 'OpenTelemetry、Prometheus、Terraform 与 Argo CD 官方文档', author: '各项目维护者', note: '观测、基础设施供给和声明式交付的实现参考' },
  ],
  parts: [
    {
      title: '第一部分 应用与容器',
      subtitle: '进程契约、镜像与运行时边界',
      chapters: [
        { slug: 'twelve-factor-app', title: '十二要素应用：可部署应用的契约' },
        { slug: 'container-runtime-oci', title: '容器运行时：OCI、runc 与 containerd' },
        { slug: 'docker-image-layers', title: '容器镜像分层与构建缓存' },
      ],
    },
    {
      title: '第二部分 工作负载与集群资源',
      subtitle: '从期望状态到可运行的服务',
      chapters: [
        { slug: 'kubernetes-core-concepts', title: 'Kubernetes 核心对象与期望状态' },
        { slug: 'kubernetes-scheduler', title: '调度器：过滤、打分、绑定与抢占' },
        { slug: 'kubernetes-network-cni', title: '集群网络与 CNI' },
        { slug: 'kubernetes-storage-pv-pvc', title: '持久卷、声明与动态供给' },
        { slug: 'kubernetes-autoscaling', title: '自动伸缩：负载、请求与节点容量' },
      ],
    },
    {
      title: '第三部分 配置与交付',
      subtitle: '可审查的制品、环境和基础设施变更',
      chapters: [
        { slug: 'helm-and-kustomize', title: '配置管理：Helm 与 Kustomize' },
        { slug: 'terraform-and-iac', title: '基础设施即代码：状态、计划与依赖图' },
        { slug: 'cicd-pipeline', title: '持续集成与持续交付流水线' },
        { slug: 'gitops-argocd', title: 'GitOps 与 Argo CD：同步期望状态' },
      ],
    },
    {
      title: '第四部分 运行与治理',
      subtitle: '信号、流量边界与资源成本',
      chapters: [
        { slug: 'observability-three-pillars', title: '可观测性：日志、指标与链路' },
        { slug: 'prometheus-metrics-model', title: 'Prometheus 数据模型与 PromQL' },
        { slug: 'opentelemetry-tracing', title: 'OpenTelemetry：遥测采集与上下文传播' },
        { slug: 'service-mesh-istio-envoy', title: '服务网格：Istio、Envoy 与流量治理' },
        { slug: 'cloud-native-cost-optimization', title: '云成本治理与 FinOps' },
      ],
    },
  ],
};
