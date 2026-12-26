---
title: 大模型推理与 KV Cache
slug: llm-inference-kv-cache
date: 2026-10-25
description: 自回归解码为什么慢，KV Cache 缓存了什么、显存怎么算，以及连续批处理与投机解码的取舍。
category: AI 工程
tags: [推理优化, KVCache, LLM]
---

生成第一个 token 时 GPU 还在算矩阵乘，之后每吐一个字，卡都在搬权重、带宽吃紧而算力用不上——同一块卡在同一个请求里判若两人。KV Cache 用显存换掉重复计算，代价是上下文一长，它比模型权重更占地方。它缓存了什么、显存怎么估、GQA 这类结构改动砍掉哪一块，以及连续批处理与延迟、吞吐之间的取舍，是推理优化里绕不开的几笔账。

## 自回归解码的两个阶段

大模型生成文本是逐个 token 吐出来的：每生成一个 token，把它接回输入，再算下一个。这带来一个关键观察——**相邻两步的输入几乎相同，只多了最后一个 token**。

推理因此被分成两个阶段：

| 阶段 | 输入 | 计算特征 | 瓶颈 |
|---|---|---|---|
| Prefill | 整个 prompt | 一次算完，矩阵乘为主 | 算力（compute-bound） |
| Decode | 上一步的输出 token | 每步只算 1 个位置 | 显存带宽（memory-bound） |

Prefill 阶段 GPU 利用率高，延迟主要是首 token 时间（TTFT）。Decode 阶段每步只算一个向量，但要把整个模型的权重从显存读一遍，**带宽被打满而算力闲置**，这就是为什么长输出的每秒 token 数（TPOT）上不去。

## KV Cache 缓存的是什么

注意力的计算需要当前位置的 Q 和所有历史位置的 K、V。如果不缓存，第 t 步就要重算前 t-1 个位置的 K、V，总计算量是 O(n²) 次投影。KV Cache 的做法很朴素：

- Prefill 时把每一层的 K、V 全部算出来存下来。
- Decode 时只算新 token 的 K、V，追加到缓存末尾，然后拿新 Q 和缓存里全部 K 做注意力。

这样每步的注意力计算从 O(t) 次投影降到 1 次，总计算量从 O(n²) 降到 O(n)。代价是显存。

```python
# KV Cache 的显存估算（单位：字节）
# 2 表示 K 和 V 各一份
kv_bytes = (
    2
    * num_layers
    * num_kv_heads      # GQA 时小于 num_attention_heads
    * seq_len
    * head_dim
    * batch_size
    * bytes_per_element  # fp16 -> 2, int8 -> 1
)
```

> KV Cache 的显存随「层数 × 序列长度 × 批大小」线性增长，与参数量无关。一个 7B 模型在 fp16 下权重约 14GB，但 8K 上下文、批量 16 的 KV Cache 可能额外吃掉十几 GB。长上下文服务里，KV Cache 往往比权重更占显存，这是所有推理框架优化的主战场。

## 用 GQA 砍掉大部分 KV 显存

标准多头注意力里每个头都有独立的 K、V。Grouped-Query Attention（GQA）让若干个 Q 头共享一组 K、V 头：8 个 Q 头配 2 个 KV 头，KV 显存直接降到 1/4。极端情况是 Multi-Query Attention（MQA），所有 Q 头共享一组 K、V。

| 方案 | Q 头数 | KV 头数 | KV 显存 | 效果 |
|---|---|---|---|---|
| MHA | 32 | 32 | 基准 | 质量最好，显存最贵 |
| GQA | 32 | 8 | 约 1/4 | 接近 MHA 质量，主流选择 |
| MQA | 32 | 1 | 约 1/32 | 省显存，质量有损，训练易不稳 |
| MLA（低秩压缩） | — | 压缩到低维 | 更低 | 需要配套实现，收益大 |

工程上现在的开源模型基本都默认 GQA，因为它在质量和显存之间给出了最省心的折中。

## PagedAttention 与连续批处理

朴素实现的 KV Cache 是「每个请求预分配一大块连续显存」，问题是：

- 请求实际生成长度不可预知，按 max_len 预留造成大量浪费。
- 不同请求的缓存碎片化，显存利用率可能只有一半。

vLLM 提出的 PagedAttention 借用了操作系统虚拟内存的思路：把 KV Cache 切成固定大小的块（block），按需分配，用块表（block table）做间接寻址。好处是显存浪费降到块内碎片级别，并且**相同前缀的请求可以共享物理块**。

配合连续批处理（continuous batching）：不等整批结束，某个请求生成完就立刻换下一个进来，GPU 不会因为一个长请求而空转。这两个机制叠加，是自建推理服务吞吐提升的主要来源。

> 连续批处理改变了「批」的语义：它不再是一组同时开始同时结束的请求，而是一个流水线式的调度池。这让吞吐量不再受最慢请求支配，但也意味着单个请求的延迟变得不可预测——对延迟敏感的服务要额外设超时和优先级。

## 其他加速手段

**1. 投机解码（Speculative Decoding）**

用一个小模型（draft）快速猜出 k 个 token，再用大模型一次前向并行验证这 k 个位置，接受前缀匹配的部分。因为验证是并行的一次前向，等于用大模型一次计算的代价换多个 token。关键前提：**draft 模型的猜测准确率要足够高**，否则白算。数学上它不改变输出分布（在拒绝采样下），这是它比量化更安全的地方。

**2. 量化**

把权重和 KV Cache 从 fp16 降到 int8/int4，减少带宽压力。Decode 阶段是带宽瓶颈，所以量化对 decode 的提速比对 prefill 明显。

**3. 前缀缓存（Prefix Caching）**

多轮对话或固定 system prompt 的场景，前缀完全相同。缓存这部分 KV，新请求只算新增部分。收益取决于前缀复用率，注意要配合缓存失效策略（前缀一变全部失效）。

**4. FlashAttention / FlashDecoding**

IO 感知的分块注意力，减少显存读写。数学等价，属于必开项。

## 工程取舍：延迟还是吞吐

| 目标 | 优先手段 | 副作用 |
|---|---|---|
| 降首 token 延迟 | 前缀缓存、chunked prefill | 需要显存存前缀 |
| 提吞吐 | 连续批处理、加大批大小 | 单请求延迟抖动 |
| 降单请求延迟 | 投机解码、量化 | 需额外小模型、精度损失 |
| 支持超长上下文 | GQA/MLA、PagedAttention、KV 量化 | 实现复杂，需验证精度 |

一个常见的配置误区：为了「更保险」把 max_tokens 设很大、把批大小设很小。结果显存被预留给永远不会生成的 token，吞吐上不去。应该按真实的输出长度分布（P95）设上限。

## 长上下文场景的特殊处理

上下文拉长到几万 token 后，KV Cache 的成本开始失控。除了 GQA 和 PagedAttention，工程上还会做几件事：

- **KV Cache 量化**：把缓存的 K、V 存成 int8 甚至更低精度，显存直接减半或更多。需要验证长上下文下的精度，通常对 attention 输出做 per-token 量化以控制误差。
- **滑窗注意力**：只保留最近若干 token 的 K、V，老 token 直接丢弃。省显存但会丢失远期信息，适合流式对话这类近期信息为主的场景。
- **前缀共享**：同一批请求共享 system prompt 的 KV，只算一次。多租户场景里这段前缀往往占总长度的很大比例。
- **分层淘汰**：不同层的 KV 重要性不同，部分层的缓存可以更早淘汰或低精度存储。

这些手段之间会互相干扰，比如同时开滑窗和前缀共享，前缀块一旦被滑窗淘汰就白算了。上线前应该把组合配置当成一个整体做压力测试，而不是逐项开关叠加。

## 常见坑

- **KV Cache 忘了释放**：异常中断的请求没回收块，服务跑一段时间后 OOM。
- **把 decode 的慢归因于算力**：decode 是带宽瓶颈，加 GPU 算力无用，要减带宽压力。
- **量化 KV Cache 后不验证**：KV 量化对长上下文的影响通常比权重量化更明显，必须跑评测。
- **前缀缓存键不完整**：缓存键只用了 prompt 文本而漏了模型版本、采样参数，会命中错误结果。
- **忽略 chunked prefill**：长 prompt 一次性 prefill 会阻塞其他请求的 decode，造成尾延迟尖刺。

## 参考资料

- Ainslie et al., 2023：GQA: Training Generalized Multi-Query Transformer Models
- Kwon et al., 2023：Efficient Memory Management for Large Language Model Serving with PagedAttention（vLLM）
- Leviathan et al., 2023：Fast Inference from Transformers via Speculative Decoding
- Dao et al., 2022：FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness
