---
title: Transformer 与自注意力机制
slug: transformer-attention-mechanics
date: 2026-10-27
description: 从缩放点积注意力讲到多头、位置编码与因果掩码，梳理 Transformer 的计算流程与工程取舍。
category: AI 工程
tags: [Transformer, 注意力机制, LLM]
seeAlso: [tokenization-and-bpe, llm-inference-kv-cache, embedding-and-vector-search, rag-architecture]
aliases: [Transformer, 自注意力, Self-Attention]
---

序列模型原本得一个词一个词往后算，序列一长，梯度早就在传递中衰减，GPU 的并行算力也无处可用。Transformer 改用一次看全序列、让每个位置自行决定关注谁，代价是复杂度随长度平方增长。这篇顺着缩放点积注意力讲到多头、位置编码与因果掩码，并说明训练与推理看到的结构为何不同。

## 为什么要放弃循环

在 Transformer 之前，处理序列靠 RNN/LSTM：一个字一个字往后算，第 t 步的隐藏状态依赖第 t-1 步。这带来两个硬伤：

- **无法并行**：序列多长就要算多少步，GPU 的并行算力用不上。
- **长距离衰减**：信息从第 1 个字传到第 500 个字，要经过 500 次变换，梯度早衰减没了。

Transformer 的做法是把「按顺序传递」换成「一次性看全序列，让每个位置自己决定关注谁」。代价是注意力对序列长度的复杂度是平方级，收益是训练可以完全并行。这个交换在 GPU 时代极其划算，也是大模型能scale起来的前提。

## 缩放点积注意力

注意力本质上是一次**软查表**：每个位置发出一个查询（Query），去和所有位置的键（Key）比对，按相似度取权重，再对值（Value）加权求和。

```python
import math
import torch
import torch.nn.functional as F

def attention(Q, K, V, mask=None):
    # Q: (batch, heads, seq_q, d_k)
    # K/V: (batch, heads, seq_k, d_k)
    scores = Q @ K.transpose(-2, -1) / math.sqrt(Q.size(-1))
    if mask is not None:
        scores = scores.masked_fill(mask == 0, float("-inf"))
    weights = F.softmax(scores, dim=-1)
    return weights @ V, weights
```

三个细节决定了实现能不能跑：

| 组件 | 作用 | 工程要点 |
|---|---|---|
| Q、K、V 投影 | 用三组线性层把输入映射到不同子空间 | 参数量是 3 × d_model × d_k |
| 缩放因子 1/√d_k | 防止点积随维度变大导致 softmax 饱和 | 分母是 d_k 的平方根，不是 d_model |
| 因果掩码 | 禁止位置 i 看到 i 之后的位置 | 用 -inf 而非 0，0 会被 softmax 当成有效权重 |

> 缩放这一步经常被忽略。假设 Q、K 的每个分量独立同分布、均值 0 方差 1，那么点积的方差约等于 d_k。d_k 越大，分数越极端，softmax 输出越接近 one-hot，梯度几乎为零。除以 √d_k 就是把方差拉回 1。

## 多头注意力

单头注意力只能表达一种「相似性」。多头注意力把 d_model 切成 h 份，每份独立做一次注意力，最后拼接再投影回 d_model：

```text
d_model = 512, h = 8  ->  每头 d_k = 64
每头各自学习一套 W_Q/W_K/W_V
输出拼接成 512 维，再过 W_O
```

这样做的直觉是：不同的头可以学到不同的关系模式，有的盯语法上的主谓一致，有的盯指代，有的盯位置邻近。注意力头的可解释性研究（如 Clark 等 2019）观察到部分头确实有明确分工，但**不能过度解读**——很多头剪掉后模型性能几乎不变。

工程上要注意：**总计算量几乎不变**，因为 h 个头各算 d_k = d_model / h，拼接后维度还原。多头的收益来自表示多样性，成本主要在显存（要存 h 份注意力矩阵）。

## 位置信息怎么进来

自注意力本身是**置换不变**的：把输入序列打乱，输出只是跟着打乱，模型分不出「猫追狗」和「狗追猫」。所以必须显式注入位置信息。主流做法：

| 方案 | 做法 | 特点 |
|---|---|---|
| 正弦绝对位置编码 | 用不同频率的 sin/cos 函数生成 | 原始论文方案，可外推到略长序列 |
| 可学习绝对位置 | 每个位置一个可训练向量 | 简单，但超出训练长度就没见过 |
| 相对位置（如 T5 bias） | 按相对距离加偏置项 | 泛化到长序列更好 |
| RoPE 旋转位置编码 | 把 Q/K 按角度旋转 | 现代开源 LLM 主流，支持外推改造 |
| ALiBi | 按距离线性惩罚注意力分数 | 无参数，长度外推简单 |

RoPE 之所以流行，是因为它把位置编码做成**旋转操作**，使得注意力分数只依赖 Q 和 K 的相对角度，天然表达相对位置，并且可以通过调整旋转底数（例如把 base 从 10000 调大）来扩展上下文长度。

> 位置编码是长上下文能力的瓶颈所在，而不是注意力计算本身。很多模型号称支持 128K 上下文，实际是训练时长度不够、靠插值或缩放硬撑，长文中间段落的信息利用率明显下降——这就是常说的 lost in the middle 现象。

## 一个 Block 的完整结构

现代 Decoder-only 模型的一个 Transformer Block 通常是：

```text
x -> LayerNorm -> 自注意力 -> 残差相加
  -> LayerNorm -> FFN(升维 4 倍再降回) -> 残差相加
```

几个约定俗成的选择：

- **Pre-LN 而非 Post-LN**：把 LayerNorm 放在子层之前，训练更稳定，可以不用 warmup 就训得动，这是深层模型能训起来的关键改动。
- **FFN 的扩张比**：通常是 4 倍，中间用 GELU 或 SwiGLU。SwiGLU 有三个矩阵，为了保持参数量不变，隐藏维度会取约 8/3 倍。
- **残差连接**：让梯度能直接回流到浅层，是 100 层以上还能收敛的前提。
- **RMSNorm**：省掉减均值的步骤，只做缩放，更快且效果相当，现代模型基本都用它。

## 复杂度与工程取舍

标准注意力的时间与显存复杂度都是 O(n²·d)，n 是序列长度。这就是长上下文的成本来源。优化路线大致三类：

| 路线 | 代表 | 思路 | 代价 |
|---|---|---|---|
| 稀疏注意力 | Longformer、BigBird | 只算局部窗口加少量全局 token | 实现复杂，召回有损 |
| 线性近似 | Performer、Linformer | 用核函数或低秩近似 softmax | 精度下降，训练不稳 |
| IO 感知 | FlashAttention | 分块计算，避免写回 HBM | 数学等价，只省显存和带宽 |

FlashAttention 值得强调：它**没有改变数学定义**，只是把 Q/K/V 分块搬进 SRAM 逐步累加，用在线 softmax 避免物化完整的 n×n 矩阵。所以它是纯粹的工程优化，不损失精度，这也是它成为事实标准的原因。

## 训练与推理看到的结构不同

同一次前向，训练和推理的代价结构差别很大，这会影响你怎么读耗时数据。

训练时要一次性算完整序列，反向传播还要保存每层的中间激活（包括注意力权重矩阵），所以显存占用远高于权重本身，batch 大小通常被激活显存卡住。推理时没有反向传播，激活只在当前层存活，但解码要反复读权重，于是瓶颈从算力转到带宽。

还有一个容易被忽略的细节：**训练时的因果掩码让每个位置都能同时算出预测，一次前向就得到 n 个位置的损失**，这是 Transformer 训练效率高的原因之一。如果哪天你的实现里每个位置单独算一次损失，先检查掩码是否退化成了逐位置循环。

## 常见坑

- **掩码用 0 而不是 -inf**：softmax(0) 是有权重的，未来信息会泄漏，训练 loss 异常低但推理崩掉。
- **忘了缩放**：维度一大就训不动，loss 卡住不动先查这里。
- **padding 与 mask 混用**：batch 内不同长度的 padding 位置必须在注意力里屏蔽，否则它们会污染有效位置的权重。
- **位置编码长度不匹配**：微调时用了比预训练更长的 max_position，直接索引越界或退化成噪声。
- **误读注意力图**：注意力权重高不等于「重要」，softmax 之后每行权重和为 1，权重分布是相对的。
- **多头数随意改**：把 head 数从 8 改成 16 而保持 d_model 不变，每个头的维度减半，表达能力可能反而下降，改结构要和预训练权重对齐。

## 参考资料

- Vaswani et al., 2017：Attention Is All You Need
- Su et al., 2021：RoFormer: Enhanced Transformer with Rotary Position Embedding
- Dao et al., 2022：FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness
- Xiong et al., 2020：On Layer Normalization in the Transformer Architecture
