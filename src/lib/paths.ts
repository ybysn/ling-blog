import { getAllPosts, type PostMeta } from './posts';

/* ==========================================================================
   阅读路径
   参考 roadmap.sh 的「路线图」与 CS 自学指南（csdiy.wiki）的「学习规划」：
   一条路径 = 若干阶段（stage）+ 每个阶段下按顺序排列的条目（slug）。
   ========================================================================== */

export interface PathStage {
  title: string;
  description: string;
  items: string[];
}

export interface ReadingPath {
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  level: '入门' | '进阶' | '专题';
  division: 'computer' | 'literature';
  stages: PathStage[];
}

export const PATHS: ReadingPath[] = [
  {
    slug: 'cs-foundations',
    title: '计算机科学基础：从门电路到操作系统',
    subtitle: '给自学者的第一张全景地图',
    description:
      '按「硬件 → 程序如何运行 → 数据结构与算法 → 操作系统 → 网络」的顺序走一遍，把零散的知识点串成一条线。适合刚开始系统自学、或想补齐基础的人。',
    level: '入门',
    division: 'computer',
    stages: [
      {
        title: '数字与硬件',
        description: '先弄清楚计算机到底在算什么：二进制、门电路、指令集与流水线。',
        items: [
          'boolean-logic-and-gates',
          'number-representation',
          'floating-point-ieee754',
          'instruction-set-architecture',
          'riscv-instruction-set',
          'cpu-pipeline',
          'pipeline-hazard-and-branch-prediction',
          'cache-memory-hierarchy',
          'cache-coherence-mesi',
        ],
      },
      {
        title: '程序如何运行',
        description: '源代码要经过编译、汇编、链接，才成为能被加载执行的文件。',
        items: [
          'compiler-pipeline',
          'lexical-analysis-regex',
          'linker-and-loader',
          'elf-file-format',
          'endianness-and-alignment',
        ],
      },
      {
        title: '数据结构与算法',
        description: '复杂度分析、基本数据结构与几种核心算法思想。',
        items: [
          'asymptotic-notation',
          'binary-tree-traversal',
          'hash-table-collisions',
          'sorting-complexity',
          'dynamic-programming',
        ],
      },
      {
        title: '操作系统',
        description: '进程、内存、文件与并发——程序运行其上的平台。',
        items: [
          'os-intro-system-call',
          'process-vs-thread',
          'virtual-memory-paging',
          'file-system-inode',
          'synchronization-locks',
        ],
      },
      {
        title: '网络',
        description: '分层模型、TCP 握手与 DNS 解析，理解一次请求的旅程。',
        items: [
          'network-layers-osi-tcpip',
          'tcp-handshake-and-teardown',
          'dns-resolution',
          'tls-handshake',
        ],
      },
    ],
  },
  {
    slug: 'algorithms-clrs',
    title: '算法导论十二讲',
    subtitle: '按 CLRS 的脉络系统过一遍算法',
    description:
      '对照《算法导论》的章节顺序：复杂度与排序、分治与递归、数据结构、图算法、动态规划与 NP 完全性。每篇都是一个可以独立阅读的专题。',
    level: '进阶',
    division: 'computer',
    stages: [
      {
        title: '基础与排序',
        description: '从循环不变式开始，理解为什么这些排序是这样的复杂度。',
        items: [
          'asymptotic-notation',
          'insertion-sort-and-loop-invariant',
          'merge-sort-analysis',
          'quicksort-analysis',
          'heap-and-heap-sort',
          'counting-radix-bucket-sort',
        ],
      },
      {
        title: '分治与递归',
        description: '递归式怎么解，随机化能带来什么。',
        items: [
          'divide-and-conquer-master-theorem',
          'recurrence-solving',
          'randomized-algorithms',
          'order-statistics-selection',
        ],
      },
      {
        title: '数据结构',
        description: '哈希表、平衡树、区间结构——不同场景下的取舍。',
        items: [
          'hash-table-collisions',
          'binary-search-boundaries',
          'red-black-tree',
          'b-tree-and-b-plus-tree',
          'segment-tree-fenwick',
        ],
      },
      {
        title: '图算法',
        description: '遍历、最短路、最小生成树、网络流与强连通分量。',
        items: [
          'graph-representation-bfs-dfs',
          'topological-sort-dag',
          'shortest-path-dijkstra',
          'bellman-ford-spfa',
          'floyd-warshall',
          'minimum-spanning-tree',
          'max-flow-min-cut',
          'bipartite-matching',
          'strongly-connected-components',
        ],
      },
      {
        title: '设计与理论',
        description: '贪心、动态规划、摊还分析，以及 NP 完全性。',
        items: [
          'greedy-algorithms',
          'huffman-coding',
          'dynamic-programming',
          'dp-knapsack-lcs-matrix-chain',
          'amortized-analysis',
          'np-complete-and-reduction',
        ],
      },
    ],
  },
  {
    slug: 'os-intro',
    title: '操作系统导论',
    subtitle: '从系统调用到内核模块',
    description:
      '把操作系统拆成三条线：并发、内存、文件与 IO，最后落到真实的 Linux 内核与容器。',
    level: '进阶',
    division: 'computer',
    stages: [
      {
        title: '概览',
        description: '用户态与内核态的边界，进程与线程，调度。',
        items: ['os-intro-system-call', 'process-vs-thread', 'cpu-scheduling', 'xv6-os-tour'],
      },
      {
        title: '并发',
        description: '锁、原子操作、条件变量与死锁。',
        items: [
          'synchronization-locks',
          'futex-and-mutex',
          'condition-variables-semaphores',
          'deadlock',
          'concurrency-bugs',
        ],
      },
      {
        title: '内存',
        description: '虚拟内存、页面置换、mmap 与页缓存。',
        items: [
          'virtual-memory-paging',
          'page-replacement',
          'mmap-and-file-mapping',
          'page-cache-and-writeback',
        ],
      },
      {
        title: '文件与 IO',
        description: 'inode、日志、中断与 DMA、磁盘调度。',
        items: [
          'file-system-inode',
          'filesystem-journaling',
          'io-devices-interrupts',
          'disk-scheduling',
          'hdd-and-ssd-internals',
        ],
      },
      {
        title: '内核与容器',
        description: '启动流程、内核模块、eBPF 与 namespace/cgroup。',
        items: [
          'boot-process',
          'kernel-boot-initramfs',
          'linux-kernel-module',
          'ebpf-observability',
          'namespace-and-cgroup',
          'virtualization-containers',
        ],
      },
    ],
  },
  {
    slug: 'networking',
    title: '计算机网络：从物理层到 HTTP/3',
    subtitle: '自底向上走一遍网络协议栈',
    description:
      '按分层模型自底向上：物理层与链路层、IP 与路由、TCP 与拥塞控制、HTTP 与 TLS，最后是代理、隧道与排障。',
    level: '进阶',
    division: 'computer',
    stages: [
      {
        title: '分层与底层',
        description: 'OSI 与 TCP/IP 模型、编码、成帧、以太网与 IP 地址。',
        items: [
          'network-layers-osi-tcpip',
          'physical-layer-encoding',
          'data-link-layer-crc',
          'ethernet-switch-arp',
          'ip-addressing-cidr',
          'ipv6-address-and-ndp',
          'nat-dhcp-icmp',
        ],
      },
      {
        title: '传输层',
        description: '可靠传输、握手挥手、拥塞控制与 Socket 编程。',
        items: [
          'reliable-transfer-sliding-window',
          'tcp-handshake-and-teardown',
          'congestion-control',
          'bbr-and-cubic-congestion',
          'tcp-bufferbloat-and-tuning',
          'socket-programming',
        ],
      },
      {
        title: '应用层',
        description: 'DNS、HTTP 的版本演进、实时通信与邮件协议。',
        items: [
          'dns-resolution',
          'dnssec-and-doh',
          'http-versions',
          'http2-frame-and-multiplexing',
          'quic-protocol-details',
          'http-caching',
          'websocket-vs-sse',
          'smtp-imap-email-protocols',
        ],
      },
      {
        title: '安全与代理',
        description: 'TLS 握手与证书、代理与负载均衡、VPN、跨域。',
        items: [
          'tls-handshake',
          'tls-certificates-and-ca',
          'proxy-explained',
          'proxy-protocol-and-l4-l7',
          'wireguard-vpn-protocol',
          'cors-explained',
        ],
      },
      {
        title: '路由与运维',
        description: '路由算法、自治系统、CDN 与排障工具。',
        items: [
          'routing-algorithms',
          'bgp-and-as',
          'cdn-and-p2p',
          'network-troubleshooting-tools',
        ],
      },
    ],
  },
  {
    slug: 'database-internals',
    title: '数据库内核：索引、事务与日志',
    subtitle: '从一条 SQL 到磁盘上的字节',
    description:
      '先理解关系模型与事务，再看索引页、缓冲池、MVCC 与日志，最后横向对比 Redis、Kafka、Elasticsearch 与 SQLite。',
    level: '进阶',
    division: 'computer',
    stages: [
      {
        title: '基础',
        description: '关系代数、SQL 的执行顺序与事务的四个特性。',
        items: [
          'relational-algebra',
          'sql-logical-execution-order',
          'acid-and-transactions',
          'transaction-isolation',
        ],
      },
      {
        title: '存储与索引',
        description: 'B+ 树在磁盘上长什么样，缓冲池怎么工作。',
        items: [
          'innodb-index-page-internals',
          'mysql-index-and-explain',
          'innodb-buffer-pool',
          'b-tree-and-b-plus-tree',
          'page-cache-and-writeback',
        ],
      },
      {
        title: '事务与日志',
        description: 'MVCC、三种日志与锁机制。',
        items: [
          'mysql-mvcc-version-chain',
          'mysql-redo-undo-binlog',
          'mysql-locks',
          'postgresql-mvcc-vacuum',
          'filesystem-journaling',
        ],
      },
      {
        title: '查询与扩展',
        description: '优化器怎么估算代价，JOIN 怎么执行，数据怎么分片。',
        items: ['query-optimizer-cost', 'mysql-join-algorithms', 'sharding-strategies'],
      },
      {
        title: '其他引擎',
        description: 'Redis、Kafka、Elasticsearch 与 SQLite 的设计取舍。',
        items: [
          'redis-data-structures',
          'redis-persistence',
          'redis-cluster-slots',
          'kafka-storage-and-isr',
          'elasticsearch-inverted-index',
          'sqlite-file-format',
        ],
      },
    ],
  },
  {
    slug: 'system-design',
    title: '后端系统设计',
    subtitle: '从缓存、限流到分布式事务',
    description:
      '把系统设计里反复出现的那十几个模式串起来：一致性、缓存、消息、事务、网关、容错与可观测性。',
    level: '进阶',
    division: 'computer',
    stages: [
      {
        title: '基本盘',
        description: '一致性模型、幂等、分片与限流。',
        items: ['cap-and-base', 'idempotency-and-retry', 'consistent-hashing', 'rate-limiting-algorithms'],
      },
      {
        title: '缓存',
        description: '缓存三大问题、布隆过滤器、淘汰算法与读写分离。',
        items: [
          'cache-problems',
          'bloom-filter-and-cache',
          'lru-and-lfu',
          'read-write-separation',
          'http-caching',
        ],
      },
      {
        title: '消息与事务',
        description: '消息队列、分布式事务、分布式锁与延迟队列。',
        items: [
          'message-queue-basics',
          'distributed-transactions-2pc',
          'saga-and-tcc',
          'distributed-lock',
          'priority-queue-and-delay',
        ],
      },
      {
        title: '架构模式',
        description: '网关、服务网格、熔断降级、背压与多活。',
        items: [
          'api-gateway-and-bff',
          'service-mesh-and-sidecar',
          'circuit-breaker-and-bulkhead',
          'backpressure-and-flow-control',
          'multi-region-architecture',
        ],
      },
      {
        title: '治理与运维',
        description: '链路追踪、可观测性、ID 生成、CDC 与共识。',
        items: [
          'distributed-tracing',
          'observability-three-pillars',
          'snowflake-id-and-clock',
          'cdc-and-data-sync',
          'consensus-raft',
          'kubernetes-core-concepts',
        ],
      },
    ],
  },
  {
    slug: 'cloud-native',
    title: '云原生实践',
    subtitle: '容器、Kubernetes 与交付流水线',
    description:
      '从十二要素应用与容器运行时出发，进入 Kubernetes 的调度、网络与存储，再到 CI/CD、GitOps 与可观测性。',
    level: '进阶',
    division: 'computer',
    stages: [
      {
        title: '基础',
        description: '十二要素、镜像分层、容器运行时与 K8s 核心对象。',
        items: [
          'twelve-factor-app',
          'docker-image-layers',
          'container-runtime-oci',
          'kubernetes-core-concepts',
        ],
      },
      {
        title: '编排',
        description: '调度、网络、存储、伸缩与配置管理。',
        items: [
          'kubernetes-scheduler',
          'kubernetes-network-cni',
          'kubernetes-storage-pv-pvc',
          'kubernetes-autoscaling',
          'helm-and-kustomize',
        ],
      },
      {
        title: '交付',
        description: '流水线、GitOps、基础设施即代码与灰度发布。',
        items: ['cicd-pipeline', 'gitops-argocd', 'terraform-and-iac', 'feature-flag-and-canary'],
      },
      {
        title: '可观测性',
        description: '日志、指标、链路三件套与 OpenTelemetry。',
        items: [
          'observability-three-pillars',
          'prometheus-metrics-model',
          'opentelemetry-tracing',
          'distributed-tracing',
        ],
      },
      {
        title: '进阶',
        description: '服务网格与成本优化。',
        items: ['service-mesh-and-sidecar', 'service-mesh-istio-envoy', 'cloud-native-cost-optimization'],
      },
    ],
  },
  {
    slug: 'programming-languages',
    title: '编程语言与运行时',
    subtitle: '五门语言的内存、并发与运行时',
    description:
      '按「语言特性 → 并发模型 → 内存管理 → 运行时」四条线，横向对比 JavaScript、Python、Go、Java、Rust 与 C++。',
    level: '进阶',
    division: 'computer',
    stages: [
      {
        title: '语言特性',
        description: '闭包、原型、类型系统与协程。',
        items: ['js-closure-and-prototype', 'typescript-type-system', 'python-gil', 'python-asyncio'],
      },
      {
        title: '并发模型',
        description: 'goroutine、AQS、Future 与 async/await。',
        items: [
          'go-concurrency',
          'go-scheduler-gmp',
          'java-juc-aqs',
          'rust-async-future',
          'csharp-async-await',
        ],
      },
      {
        title: '内存管理',
        description: 'GC、所有权、逃逸分析与 RAII。',
        items: [
          'go-memory-allocator',
          'jvm-memory-and-gc',
          'rust-ownership-borrow',
          'cpp-move-and-raii',
        ],
      },
      {
        title: '运行时',
        description: '类加载、隐藏类与 FPM 模型。',
        items: ['jvm-class-loading', 'v8-hidden-class-ic', 'php-runtime-fpm'],
      },
    ],
  },
  {
    slug: 'ai-engineering',
    title: 'AI 工程：从 Transformer 到 Agent',
    subtitle: '大模型应用开发的知识地图',
    description:
      '先懂模型本身（注意力、分词、推理、量化），再做应用（提示、工具调用、RAG、Agent），最后是微调、评测与安全。',
    level: '入门',
    division: 'computer',
    stages: [
      {
        title: '模型基础',
        description: '注意力机制、分词、KV Cache 与模型压缩。',
        items: [
          'transformer-attention-mechanics',
          'tokenization-and-bpe',
          'llm-inference-kv-cache',
          'quantization-and-distillation',
        ],
      },
      {
        title: '提示与调用',
        description: '提示工程、结构化输出、工具调用、Agent 循环与 MCP。',
        items: [
          'prompt-engineering-basics',
          'structured-output-json-schema',
          'function-calling-and-agents',
          'agent-tool-use-loop',
          'mcp-protocol',
        ],
      },
      {
        title: '检索增强',
        description: '向量检索、索引、重排与 RAG 全流程。',
        items: [
          'embedding-and-vector-search',
          'vector-index-hnsw-ivf',
          'rerank-and-hybrid-search',
          'rag-architecture',
        ],
      },
      {
        title: '训练与评测',
        description: '参数高效微调与评测方法。',
        items: ['lora-and-fine-tuning', 'eval-and-benchmark'],
      },
      {
        title: '安全',
        description: '提示注入与隔离执行。',
        items: ['prompt-injection-defense', 'sandbox-and-isolation'],
      },
    ],
  },
  {
    slug: 'tang-poetry',
    title: '唐诗阅读路径',
    subtitle: '从《诗经》读到晚唐',
    description:
      '按时间顺序读唐诗：先看它的源头（《诗经》、楚辞、汉乐府、建安与陶渊明、永明体），再依次读初唐、盛唐、中唐、晚唐，最后看后人的选本与诗论。',
    level: '入门',
    division: 'literature',
    stages: [
      {
        title: '源头',
        description: '唐诗之前的诗歌传统，以及格律是怎么形成的。',
        items: [
          'shijing-guofeng-ya-song',
          'chuci-quyuan-lisao',
          'han-yuefu-moshang-sang',
          'gushi-shijiushou',
          'jianan-literature-sancao',
          'tao-yuanming-tianyuan-shi',
          'yongming-style-tonal',
          'tang-poetry-form-rhythm',
          'chen-ziang-youshi',
          'chutang-four-masters',
        ],
      },
      {
        title: '盛唐',
        description: '李白、杜甫、王维、孟浩然与边塞诗。',
        items: [
          'li-bai-romantic-poetry',
          'du-fu-poet-historian',
          'wang-wei-shan-shui-tianyuan',
          'meng-haoran-tianyuan',
          'biansai-poetry-cen-shen-gao-shi',
        ],
      },
      {
        title: '中唐',
        description: '韩愈、白居易、柳宗元与李贺。',
        items: ['han-yu-yiwen-weishi', 'bai-juyi-xin-yuefu', 'liu-zongyuan-yuzhe', 'li-he-shigui'],
      },
      {
        title: '晚唐',
        description: '杜牧与李商隐。',
        items: ['du-mu-yongshi', 'li-shangyin-wan-tang'],
      },
      {
        title: '选本与批评',
        description: '唐诗是怎么被经典化的，后人怎么评价。',
        items: ['tang-poetry-anthology', 'shipin-canglang-huahua', 'renjian-cihua'],
      },
    ],
  },
  {
    slug: 'modern-chinese-literature',
    title: '中国现代文学三十年',
    subtitle: '从文学革命到当代文学',
    description:
      '按文学史的脉络：五四与文学革命、二三十年代的小说与诗、战时与解放区文学、十七年与新时期，一直到当代的诗歌与小说。',
    level: '入门',
    division: 'literature',
    stages: [
      {
        title: '起点：文学革命',
        description: '胡适、鲁迅、周作人、郁达夫、徐志摩、郭沫若。',
        items: [
          'hu-shi-literary-revolution',
          'lu-xun-nahan',
          'lu-xun-yecao',
          'zhou-zuoren-santi',
          'yu-dafu-chenlun',
          'xu-zhimo-xinyue',
          'guo-moruo-nvshen',
        ],
      },
      {
        title: '小说',
        description: '茅盾、巴金、老舍、沈从文、废名、施蛰存、丁玲、萧红。',
        items: [
          'mao-dun-ziye',
          'ba-jin-jia',
          'lao-she-luotuo-xiangzi',
          'shen-congwen-biancheng',
          'fei-ming-jingpai',
          'shi-zhecun-xinganjue',
          'ding-ling-shafei',
          'xiao-hong-hulanhe',
        ],
      },
      {
        title: '诗与戏剧',
        description: '戴望舒、艾青、卞之琳、穆旦与曹禺。',
        items: [
          'dai-wangshu-xiandai-pai',
          'ai-qing-shi',
          'bian-zhilin-shi',
          'mu-dan-jiuye',
          'cao-yu-leiyu',
        ],
      },
      {
        title: '战时与解放区',
        description: '张爱玲、钱钟书、林语堂、沙汀与艾芜、赵树理、孙犁。',
        items: [
          'zhang-ailing',
          'qian-zhongshu-weicheng',
          'lin-yutang-rensheng',
          'sha-ting-sanji',
          'zhao-shuli-shan-yao',
          'sun-li-baiyangdian',
        ],
      },
      {
        title: '当代',
        description: '八十年代诗歌、寻根文学、先锋小说、乡土与科幻。',
        items: [
          'shi-zhi-poetry-1980s',
          'menglong-poetry',
          'hai-zi-shiren',
          'xi-chuan-yu-jian',
          'a-cheng-qiwang',
          'mo-yan-honggaoliang',
          'chen-zhongshi-baolu',
          'yu-hua-xianfeng',
          'su-tong-huangque',
          'ge-fei-xushi',
          'liu-cixin-santi',
          'shi-tie-sheng-womenditan',
        ],
      },
    ],
  },
  {
    slug: 'classical-novels',
    title: '明清小说阅读路径',
    subtitle: '从志怪传奇到章回巨著',
    description:
      '先读小说的源头（神话、志怪、笔记、传奇、话本），再读四大奇书与《红楼梦》《儒林外史》《聊斋》，最后看戏曲与晚清小说。',
    level: '入门',
    division: 'literature',
    stages: [
      {
        title: '源头',
        description: '神话、志怪、笔记、传奇、话本与拟话本。',
        items: [
          'shanggu-shenhua-shanhaijing',
          'zhiguai-soushenji',
          'shishuo-xinyu',
          'tang-chuanqi',
          'song-yuan-huaben',
          'sanyan-erpai',
        ],
      },
      {
        title: '四大奇书与神魔',
        description: '《三国演义》《水浒传》《西游记》《金瓶梅》《封神演义》。',
        items: ['sanguo-yanyi', 'shuihu-zhuan', 'xiyouji', 'jinpingmei', 'fengshen-yanyi'],
      },
      {
        title: '巅峰',
        description: '《红楼梦》《儒林外史》《聊斋志异》。',
        items: ['hongloumeng', 'rulin-waishi', 'liaozhai-zhiyi'],
      },
      {
        title: '戏曲',
        description: '元曲、《西厢记》《牡丹亭》与明清传奇。',
        items: ['yuan-qu-and-dou-e', 'xixiangji', 'mudanting', 'changshengdian-taohuashan'],
      },
      {
        title: '叙事艺术与晚清',
        description: '章回体叙事、谴责小说与词学批评。',
        items: ['zhanghuiti-narrative-art', 'qianze-novel', 'renjian-cihua'],
      },
    ],
  },
];

export function getPathBySlug(slug: string): ReadingPath | undefined {
  return PATHS.find((p) => p.slug === slug);
}

export interface ResolvedStage {
  title: string;
  description: string;
  items: PostMeta[];
}

export interface ResolvedPath {
  path: ReadingPath;
  stages: ResolvedStage[];
  total: number;
}

export function resolvePath(path: ReadingPath): ResolvedPath {
  const bySlug = new Map(getAllPosts().map((p) => [p.slug, p]));
  const stages = path.stages.map((stage) => {
    const items = stage.items.map((slug) => {
      const post = bySlug.get(slug);
      if (!post) {
        throw new Error(`阅读路径「${path.title}」的阶段「${stage.title}」引用了不存在的条目：${slug}`);
      }
      return post;
    });
    return { title: stage.title, description: stage.description, items };
  });
  return { path, stages, total: stages.reduce((n, s) => n + s.items.length, 0) };
}

export function getAllPaths(): ResolvedPath[] {
  return PATHS.map(resolvePath);
}
