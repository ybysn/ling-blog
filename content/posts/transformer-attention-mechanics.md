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

序列表示需要同时回答两个问题：当前元素包含什么信息，以及它与其他元素有什么关系。循环神经网络（RNN）按时间步更新隐藏状态，使距离较远的元素通过一系列状态变换相互作用。LSTM 等门控结构改善了信息保存与梯度传播，却不消除长链依赖带来的优化困难；具体梯度是否衰减或爆炸，还取决于权重、激活和初始化，不能概括为必然消失。更重要的是，第 $t$ 步状态依赖第 $t-1$ 步，标准实现难以沿序列维同时计算。

自注意力改用另一条路径：对每个位置构造查询，用它与各位置的键计算相关性，再对相应的值加权求和。两个相隔很远的元素可以直接建立连接，序列中不同位置的投影与注意力分数也能并行计算。这种结构并非没有代价。稠密注意力的两两分数随序列长度平方增长，注意力本身也不自动识别元素顺序；训练与自回归推理还具有不同的状态复用方式。

本章从位置表示和查询、键、值的抽象出发，推导缩放点积注意力与多头结构，讨论位置编码、完整 Transformer block、复杂度和 KV cache，最后落实为可检查的 PyTorch 实现。记号约定如下：序列长度为 $n$，模型宽度为 $d$，头数为 $h$，每头键、查询维度为 $d_k$，值维度为 $d_v$；常见取值为 $d_k=d_v=d/h$。

## 2.1 从位置序列到内容关联

设输入是 $n$ 个 $d$ 维向量，组成矩阵

$$
X=\begin{bmatrix}x_1^\top\\x_2^\top\\\vdots\\x_n^\top\end{bmatrix}\in\mathbb{R}^{n\times d}.
\tag{2-1}
$$

矩阵的一行对应一个位置，而不是天然带有先后意义的编号。图像 patch、文本 token 或事件记录都可以采用这种表示。模型若只逐行做相同的非线性变换，位置之间不会交换信息；若使用无掩码自注意力，每个输出位置则可以根据输入内容读取其他位置。

无位置信息、无位置相关掩码时，自注意力对输入行排列具有**置换等变性**。设 $P$ 是置换矩阵，$F$ 表示无位置编码的自注意力，则

$$
F(PX)=PF(X).
\tag{2-2}
$$

输入顺序改变后，输出只按同样方式重新排列，并非输出保持不变，因此不能称为置换不变。加入绝对位置编码后，各行对应的编码不再随内容一起简单置换，上述性质通常不成立；因果掩码也明确依赖位置，必须另行分析。RoPE 等位置机制同样使式（2-2）不再直接适用。

RNN 与自注意力的区别也不宜表述为“串行”与“并行”的简单二分。前者的核心限制是时间依赖链，后者在一层内能并行计算多个位置，但深层网络仍逐层计算，自回归生成仍逐 token 推进。自注意力以 $n^2$ 量级的两两交互换取较短的信息路径和更宽的并行计算面，是否更快取决于长度、宽度、硬件和实现。

## 2.2 查询、键与值的抽象

注意力可以看作可微分的内容寻址。对同一输入使用三组线性投影：

$$
Q=XW_Q,\qquad K=XW_K,\qquad V=XW_V,
\tag{2-3}
$$

其中 $W_Q,W_K\in\mathbb{R}^{d\times d_k}$，$W_V\in\mathbb{R}^{d\times d_v}$。于是 $Q,K\in\mathbb{R}^{n\times d_k}$，$V\in\mathbb{R}^{n\times d_v}$。第 $i$ 个查询 $q_i$ 表示当前位置希望检索的特征，第 $j$ 个键 $k_j$ 表示候选位置可被匹配的特征，$v_j$ 则是匹配后参与混合的内容。

这三个名称是计算角色，不是对神经元语义的固定解释。同一输入可以被映射为不同的查询与键，使“用什么条件查找”和“以什么特征被查找到”分别学习；值投影又允许检索条件与实际传递的信息不同。线性层通常还含偏置，现代大模型中也有省略偏置或采用分组查询注意力的设计，本章先以标准多头注意力为准。

未缩放的匹配分数为 $s_{ij}=q_i^\top k_j$。当两个向量方向一致时，点积为正且较大；方向相反时较小。点积还受向量长度影响，因此它不是余弦相似度，除非另行归一化。分数经 softmax 变为权重

$$
a_{ij}=\frac{\exp(s_{ij})}{\sum_{r=1}^{n}\exp(s_{ir})},\qquad
z_i=\sum_{j=1}^{n}a_{ij}v_j.
\tag{2-4}
$$

**例 2-1　两个候选位置的加权**

设某查询对两个键的分数分别为 $0$ 与 $\ln 3$，对应值为 $v_1=[2,0]^\top$、$v_2=[0,4]^\top$。softmax 分母为 $1+3=4$，所以 $a_1=1/4$、$a_2=3/4$，输出为

$$
z=\frac14\begin{bmatrix}2\\0\end{bmatrix}+\frac34\begin{bmatrix}0\\4\end{bmatrix}
=\begin{bmatrix}0.5\\3\end{bmatrix}.
$$

softmax 的权重非负且每行和为 $1$，输出是候选值的凸组合。但权重高不等于该位置对最终预测具有同等的因果贡献，因为 $v_j$ 的范数、后续投影、残差分支和其他层都会影响结果。注意力图可用于观察计算分配，不能单独充当完整解释。

## 2.3 缩放点积与掩码语义

### 2.3.1 为什么除以 $\sqrt{d_k}$

标准缩放点积注意力为

$$
\operatorname{Attention}(Q,K,V)=
\operatorname{softmax}\!\left(\frac{QK^\top}{\sqrt{d_k}}+B\right)V,
\tag{2-5}
$$

其中 $B$ 可表示掩码或位置偏置，softmax 沿键所在维计算。缩放的目的在于控制分数的数值尺度。设某次点积中 $q$ 与 $k$ 的各分量相互独立，均值为 $0$、方差为 $1$，则

$$
\mathbb{E}[q^\top k]=0,\qquad
\operatorname{Var}(q^\top k)=d_k.
\tag{2-6}
$$

若 $d_k=64$，标准差约为 $8$；除以 $\sqrt{d_k}=8$ 后，在这一简化假设下方差回到 $1$。若不缩放，较大的分数进入 softmax 饱和区，一些权重接近 $1$、其余接近 $0$，加权输出对多数分数变化的导数会变小。式（2-6）是建立尺度直觉的模型，不保证训练后的投影仍满足独立同分布条件；工程上仍应保留标准缩放或采用有依据的等价参数化。

### 2.3.2 布尔掩码与加性掩码

掩码决定在归一化之前哪些键不可参与。本章约定布尔张量 `keep` 中 `True` 表示保留，其形状为 $(n_q,n_k)$ 或能广播到 $(b,h,n_q,n_k)$。加性掩码 `bias` 则直接加到分数上，禁止项用负无穷，允许项用 $0$；两种接口不应混用。

对自回归第 $i$ 个位置，只允许 $j\le i$：

$$
\operatorname{causal}(i,j)=
\begin{cases}
0,&j\le i,\\
-\infty,&j>i.
\end{cases}
\tag{2-7}
$$

批处理中的 padding 还需按键位置屏蔽。设 `key_valid[j]` 表示第 $j$ 个键是否有效，则总保留条件为 `causal_keep & key_valid`，而不是先做一种掩码后覆盖另一种。查询位于 padding 时通常不产生训练损失，但若它被允许关注若干有效键，注意力本身仍可能得到有限输出，因此损失掩码和注意力掩码承担不同职责。

整行所有分数都为 $-\infty$ 时，稳定 softmax 的归一化项会退化为 $-\infty$ 与 $-\infty$ 相减以及零除，可能产生 NaN。可靠实现应保证每个有效查询至少有一个有效键，并对空行约定处理方式；不能假设 `masked_fill` 会自动解决空行。另一个边界是浮点精度：在 float16 中直接写入某些极小有限数并不等价于 $-\infty$，语义应清晰，内核如何处理也需实际验证。

**代码段 2-1　合并因果与 padding 掩码**

```python
import math
import torch


def scaled_dot_product_attention(q, k, v, keep=None):
    """q: (b, h, n_q, d_k); k: (b, h, n_k, d_k)
    v: (b, h, n_k, d_v); keep: True 表示允许关注。
    keep 必须能广播到 (b, h, n_q, n_k)。
    """
    if q.ndim != 4 or k.ndim != 4 or v.ndim != 4:
        raise ValueError("q, k, v 必须是四维张量")
    if q.shape[-1] != k.shape[-1] or k.shape[-2] != v.shape[-2]:
        raise ValueError("键维或键、值序列长度不一致")

    scores = q @ k.transpose(-2, -1) / math.sqrt(q.shape[-1])
    if keep is not None:
        keep = keep.to(device=q.device, dtype=torch.bool)
        if not torch.all(keep.expand_as(scores).any(dim=-1)):
            raise ValueError("至少一行没有任何可用键，需先处理空行")
        scores = scores.masked_fill(~keep, float("-inf"))
    weights = torch.softmax(scores, dim=-1)
    return weights @ v, weights


def causal_padding_keep(n_q, n_k, key_valid, offset=0):
    """返回 (b, 1, n_q, n_k)，供多头广播。
    key_valid: (b, n_k)，True 表示非 padding。
    offset: 当前查询块之前已有多少个键。
    """
    q_pos = torch.arange(offset, offset + n_q, device=key_valid.device)
    k_pos = torch.arange(n_k, device=key_valid.device)
    causal = k_pos[None, :] <= q_pos[:, None]
    return causal[None, None, :, :] & key_valid[:, None, None, :]
```

这里 `offset=0` 对应完整序列，且 `n_q=n_k`；增量解码时，新查询的绝对位置为此前缓存长度。若查询是一块新 token，而键包含前缀与当前块，`n_k` 和 `offset` 必须一致设置。代码段 2-1 显式返回权重，便于教学和检查，但不是长序列的高显存实现。

## 2.4 多头注意力与形状推导

单个注意力分布对每个查询给出一组归一化权重。多头机制在不同投影子空间分别计算注意力，再拼接各头输出：

$$
\operatorname{head}_r=\operatorname{Attention}(XW_Q^{(r)},XW_K^{(r)},XW_V^{(r)}),
$$

$$
\operatorname{MHA}(X)=
\operatorname{Concat}(\operatorname{head}_1,\ldots,\operatorname{head}_h)W_O.
\tag{2-8}
$$

设 $d_v=d/h$，各头投影为 $W_Q^{(r)},W_K^{(r)}\in\mathbb{R}^{d\times d_k}$、$W_V^{(r)}\in\mathbb{R}^{d\times d_v}$，输出投影为 $W_O\in\mathbb{R}^{hd_v\times d}$。在 PyTorch 中通常将 $(b,n,d)$ 先投影为 $(b,n,h,d_k)$，再交换为 $(b,h,n,d_k)$。`view` 与 `transpose` 的语义不同：前者重解释连续布局中的形状，后者交换逻辑维度；需要拼接或展平时，常先调用 `contiguous()` 或使用 `reshape`。

**表 2-1　标准多头注意力的主要张量**

| 张量 | 形状 | 含义 |
|---|---|---|
| 输入 $X$ | $(b,n,d)$ | 批大小、序列长度、模型宽度 |
| 单头 $Q_r,K_r$ | $(b,n,d_k)$ | 第 $r$ 个头的内容匹配表示 |
| 单头 $V_r$ | $(b,n,d_v)$ | 第 $r$ 个头被加权的内容 |
| 分数矩阵 | $(b,h,n,n)$ | 每个查询对每个键的未归一化分数 |
| 拼接结果 | $(b,n,hd_v)$ | 恢复总宽度后接输出投影 |

**例 2-2　八头模型的形状与参数**

取 $b=2$、$n=128$、$d=512$、$h=8$，令 $d_k=d_v=64$。投影并换轴后，$Q,K$ 的形状均为 $(2,8,128,64)$，分数为 $(2,8,128,128)$，注意力输出回到 $(2,128,512)$。四个 $512\times512$ 投影矩阵共有

$$
4\times512^2=1{,}048{,}576
$$

个权重，未计偏置。分数张量有 $2\times8\times128^2=262{,}144$ 个元素，float16 下原始存储约 $0.5\,\mathrm{MiB}$；若同时保存 softmax 权重及反向传播所需中间量，实际训练占用还会增加。

多头提供了并行子空间，并不保证第 $r$ 个头固定表示句法、指代或局部关系。研究曾在特定模型和任务中观察到某些头与语言现象相关，但头的作用会随层、训练目标和上下文变化，头之间也可能冗余或协同。删除、合并头以及改变 $h$ 都应通过训练和评估判断，不能从头的编号推定语义。

## 2.5 位置编码与相对位置

式（2-2）说明，无位置信息时模型只能对行集合作出等变响应，不能区分词序所表达的不同结构。位置机制向注意力或输入表示注入位置依赖，常见方案见表 2-2。

**表 2-2　位置表示的主要方式**

| 方式 | 信息进入位置 | 特点与边界 |
|---|---|---|
| 正弦绝对位置编码 | 与 token 表示相加 | 无训练参数，由固定频率构造；长序列表现仍取决于模型与训练 |
| 可学习绝对位置编码 | 与 token 表示相加 | 表达灵活，位置表长度与索引范围需要管理 |
| 相对位置偏置 | 加到注意力分数 | 直接依据距离调整匹配，不同实现参数化不同 |
| RoPE | 旋转各位置的 $Q,K$ | 使点积包含相对位移结构，广泛用于现代语言模型 |
| ALiBi | 按距离加入线性偏置 | 无额外位置嵌入表，斜率及训练方式影响行为 |

原 Transformer 的正弦编码对位置 $p$、维度索引 $i$ 使用

$$
PE_{p,2i}=\sin(p/10000^{2i/d}),\qquad
PE_{p,2i+1}=\cos(p/10000^{2i/d}).
\tag{2-9}
$$

不同维度具有不同周期，因而能提供多尺度位置信息。它具有固定定义，并不等于训练后模型可以任意外推到未见长度。

RoPE 将 $d_k$ 维查询和键分成二维子向量。以第 $m$ 对维度、位置 $p$ 为例，令 $\theta_m=base^{-2m/d_k}$，旋转可写为

$$
\begin{bmatrix}q'_{p,2m}\\q'_{p,2m+1}\end{bmatrix}
=
\begin{bmatrix}\cos p\theta_m&-\sin p\theta_m\\
\sin p\theta_m&\cos p\theta_m\end{bmatrix}
\begin{bmatrix}q_{p,2m}\\q_{p,2m+1}\end{bmatrix}.
\tag{2-10}
$$

对键在位置 $s$ 做同类旋转后，二维旋转矩阵满足 $R(p)^\top R(s)=R(s-p)$，所以该对维度对点积的贡献可表示为原向量与相对角度 $(s-p)\theta_m$ 的函数。它是在匹配计算中引入相对位置，而非把整层网络变成只依赖相对距离；残差流、其他位置机制和具体实现仍需区分。

调整 RoPE 的 `base`、频率缩放或位置插值会改变不同长度的相位分布，可作为长上下文适配方法的一部分，但不会自动保证外推。模型可能未学过新范围中的表示，长序列的数据分布、训练目标和评估方式也会变化。位置编码不是长上下文的唯一瓶颈：$n^2$ 计算与访存、KV cache 容量、长程信息利用、训练数据覆盖和评估污染都可能限制结果。宣称上下文窗口扩展时，应同时说明位置变换、继续训练与实际任务验证。

## 2.6 完整 Transformer block

原 Transformer 同时给出编码器与解码器。现代自回归语言模型通常采用 decoder-only 堆叠，单个 Pre-LN block 可写为

$$
Y=X+\operatorname{MHA}(\operatorname{Norm}(X)),
$$

$$
Z=Y+\operatorname{FFN}(\operatorname{Norm}(Y)).
\tag{2-11}
$$

其中 Norm 可以是 LayerNorm 或 RMSNorm，FFN 对每个位置独立作用。经典两层 FFN 为

$$
\operatorname{FFN}(u)=\phi(uW_1+b_1)W_2+b_2,
\tag{2-12}
$$

$\phi$ 可取 ReLU 或 GELU；SwiGLU 等门控变体使用额外投影，不能只沿用普通 FFN 的形状而声称参数量不变。

Pre-LN 将归一化放在子层之前，残差路径保留较直接的恒等分支。Xiong 等对 Post-LN 与 Pre-LN 的分析表明，归一化位置会影响深层 Transformer 的梯度和训练稳定性，Pre-LN 在相关实验中降低了对 warmup 的敏感性。这并不构成所有深度、初始化、优化器和数据条件下都无需 warmup 的普遍定律，学习率策略仍须由训练规模与实测决定。

**代码段 2-2　Pre-LN block 的结构**

```python
import torch
import torch.nn as nn


class PreLNBlock(nn.Module):
    def __init__(self, d_model, n_heads, d_ff, attention):
        super().__init__()
        self.norm1 = nn.LayerNorm(d_model)
        self.norm2 = nn.LayerNorm(d_model)
        self.attention = attention
        self.ffn = nn.Sequential(
            nn.Linear(d_model, d_ff),
            nn.GELU(),
            nn.Linear(d_ff, d_model),
        )

    def forward(self, x, keep=None):
        # x: (b, n, d_model)；attention 返回 (b, n, d_model)。
        x = x + self.attention(self.norm1(x), keep=keep)
        return x + self.ffn(self.norm2(x))
```

代码段 2-2 省略 dropout 是为了突出数据流，完整训练模型还应按设计加入正则化。`attention` 模块负责多头形状变换并接收统一掩码；多个 block 堆叠后通常还有最终归一化与输出投影。权重是否绑定到词嵌入、词表输出如何缩放，不属于注意力本身，却会影响整体模型行为。

## 2.7 计算量、存储量与 IO

复杂度分析应分别计算注意力交互和模型宽度带来的线性层。对 $QK^\top$，共有 $n^2$ 个分数，每个点积约需 $d_k$ 次乘加；所有头合计约为 $O(n^2h d_k)=O(n^2d)$。权重与 $V$ 相乘也是 $O(n^2d)$。$Q,K,V,O$ 四个稠密投影的乘加量约为 $4nd^2$，FFN 也随 $nd^2$ 增长。因此一层的主要量级可写为

$$
O(n^2d+nd^2),
\tag{2-13}
$$

而不是笼统地把所有计算都归为 $O(n^2)$。标准实现显式保存分数和注意力权重时，单头为 $O(n^2)$，$b$ 个样本、$h$ 个头为 $O(bhn^2)$；输入、投影和输出另有 $O(bnd)$ 级存储。训练中若为反向传播保存这些中间激活，显存随批量、层数和长度显著增加。推理不保存反向图，但仍需当前计算激活，自回归场景还可能有 KV cache。

**例 2-3　平方项与宽度项的手算**

取 $n=4096$、$d=4096$，忽略常数及 FFN。平方交互项的乘加规模按 $n^2d$ 计为

$$
4096^2\times4096=68{,}719{,}476{,}736,
$$

约为 $6.87\times10^{10}$；四个 $Q,K,V,O$ 投影按 $4nd^2$ 计也是约 $2.75\times10^{11}$ 次乘加。把长度加倍而宽度不变时，前者约增至 $4$ 倍，后者约增至 $2$ 倍。这个比较说明两项不能互相替代，真实运行时间还受矩阵形状、算子融合、带宽和并行效率影响。

**表 2-3　注意力优化路线的目标差异**

| 路线 | 数学结果与存储方式 | 主要限制 |
|---|---|---|
| 显式稠密注意力 | 计算完整 softmax，通常物化 $n\times n$ 分数或权重 | 长序列存储与访存压力大 |
| 稀疏或局部注意力 | 只计算选定连接，改变可访问关系 | 表达能力、内核效率和任务适配需验证 |
| 核化、低秩等近似 | 以其他计算结构近似原注意力 | 近似误差与稳定性取决于方法 |
| IO 感知精确注意力 | 保持 softmax 注意力定义，分块计算，不物化完整分数矩阵 | 仍承担稠密两两计算，收益依赖硬件与内核 |

FlashAttention 通过分块和在线 softmax，在近端存储中维护归一化所需的运行统计，减少高带宽内存与片上存储之间的数据传输。它属于**精确注意力**：目标不是用低秩或核函数近似 softmax，也不是必须保存完整 $n^2$ 权重矩阵。精确指数、掩码和加权求和的数学定义仍保留，但不等于不同实现的每次浮点舍入都完全相同。其加速来自 IO 与融合等因素，并非所有形状、硬件和实现都无条件更快。

## 2.8 自回归训练、增量推理与 KV cache

对词元序列 $x_{1:n}$，自回归目标为

$$
\log p(x_{1:n})=\sum_{t=1}^{n}\log p(x_t\mid x_{<t}).
\tag{2-14}
$$

训练时可在一次前向中计算多个位置的预测，再由因果掩码阻止未来信息，并将每个位置的损失限制在有效 token 上。这种并行指多个训练位置共享矩阵计算，不表示序列依赖被删除。若移位标签错误，即使掩码正确，模型也可能直接看到待预测答案。

增量推理分为前缀处理和逐 token 解码。每层对当前输入重新计算 $q_t,k_t,v_t$，但历史位置的 $K,V$ 在模型参数和历史激活固定时无需重算，可以缓存。第 $t$ 步只把当前查询与全部历史及当前键计算注意力，再追加当前 $K,V$。因此标准自注意力从重复计算整段前缀转为每步处理一个查询，但每步读取的缓存仍随上下文增长。

设批量为 $b$、层数为 $L$、头数为 $h$、缓存长度为 $n$、每头维度为 $d_h$，元素字节数为 $e$，标准 MHA 的 KV cache 原始大小约为

$$
M_{KV}=2Lbhn d_h e.
\tag{2-15}
$$

系数 $2$ 分别对应 $K$ 与 $V$。每层、每样本可保存为两个 $(h,n,d_h)$ 张量，也可合并为 $(b,h,n,d_h)$。缓存布局必须与实际内核一致，追加时还要区分逻辑长度和预分配容量。

**例 2-4　缓存容量估算**

取 $L=32$、$b=1$、$h=32$、$n=8192$、$d_h=128$、$e=2$（float16），则

$$
M_{KV}=2\times32\times1\times32\times8192\times128\times2
=4{,}294{,}967{,}296\ \mathrm{B}=4\ \mathrm{GiB}.
$$

这里只计有效元素的原始容量，不含分配器余量、对齐、元数据、临时激活和模型权重。多查询或分组查询注意力减少 KV 头数，可按实际缓存头数替换式（2-15）中的 $h$；量化缓存则需另计比例因子等开销。

**代码段 2-3　多头增量注意力的最小复现**

```python
import torch


def decode_step(q_new, k_new, v_new, cache=None):
    """q_new/k_new: (b, h, 1, d_k)，v_new: (b, h, 1, d_v)。
    cache 为 None 或 (k_cache, v_cache)，历史长度均为 n_past。
    返回输出和新缓存；不修改调用者传入的缓存。
    """
    if cache is None:
        k_all, v_all = k_new, v_new
    else:
        k_cache, v_cache = cache
        k_all = torch.cat((k_cache, k_new), dim=-2)
        v_all = torch.cat((v_cache, v_new), dim=-2)

    # 当前查询可看到全部历史与当前位置，不需要额外因果掩码。
    y, _ = scaled_dot_product_attention(q_new, k_all, v_all)
    return y, (k_all, v_all)
```

代码段 2-3 用于验证语义，不适合作为高性能生成循环：`torch.cat` 每步可能复制已有缓存，显式权重也会分配 $(b,h,1,n)$ 张量。工程实现通常预分配缓存并按位置写入，采用融合解码内核。训练和推理的差别不能简单归纳为“训练占激活、推理只占缓存”：训练也可能采用激活重计算和 IO 感知内核，推理的前缀阶段同样有大激活，解码还涉及权重与缓存读取、批量调度和内存带宽。

## 2.9 从参考实现到可靠实现

可靠实现首先固定张量与掩码约定，再验证数学性质。一个多头模块可采用下面的接口：输入为 $(b,n,d)$，布尔掩码按“True 保留”解释，输出保持 $(b,n,d)$。这里选择显式注意力函数，便于与朴素公式逐项比较；生产代码可根据环境改用经过验证的融合算子。

**代码段 2-4　多头注意力模块**

```python
import math
import torch
import torch.nn as nn


class MultiHeadAttention(nn.Module):
    def __init__(self, d_model, n_heads):
        super().__init__()
        if d_model % n_heads != 0:
            raise ValueError("d_model 必须能被 n_heads 整除")
        self.d_model = d_model
        self.n_heads = n_heads
        self.d_head = d_model // n_heads
        self.qkv = nn.Linear(d_model, 3 * d_model)
        self.out = nn.Linear(d_model, d_model)

    def forward(self, x, keep=None):
        # x: (b, n, d)；keep 可广播到 (b, h, n, n)。
        b, n, d = x.shape
        if d != self.d_model:
            raise ValueError("输入最后一维与 d_model 不一致")
        qkv = self.qkv(x).reshape(b, n, 3, self.n_heads, self.d_head)
        q, k, v = qkv.permute(2, 0, 3, 1, 4).unbind(0)
        y, _ = scaled_dot_product_attention(q, k, v, keep=keep)
        y = y.transpose(1, 2).reshape(b, n, d)
        return self.out(y)
```

代码段 2-4 中 `qkv` 的形状为 $(b,n,3,h,d_h)$，置换后为 $(3,b,h,n,d_h)$，拆分得到三个 $(b,h,n,d_h)$ 张量。`reshape` 在输出投影前恢复 $(b,n,d)$，不依赖转置后的张量连续。由于 `qkv` 将三个投影合为一次矩阵乘法，参数初始化与单独线性层略有布局差异，但每段的逻辑形状明确。

实现完成后，至少应进行以下验证：

1. **形状与有限值**：用非对称批量、长度和头数检查输出形状，确认有效输入下无 NaN；单独测试空掩码行是否按约定报错或处理。
2. **因果性**：扰动位置 $i$ 之后的输入，位置 $i$ 的输出不应改变；训练标签另行右移，避免把掩码正确误当成目标正确。
3. **padding 一致性**：在键尾追加 padding 并同步扩展掩码，有效位置输出应在浮点容差内一致，同时确认损失不统计无效位置。
4. **增量等价**：以相同参数先跑完整因果序列，再逐 token 使用 KV cache，比较输出；位置索引必须包括 `n_past`，RoPE 尤其不能从每个新块的零位置重新计数。
5. **参考实现对照**：小尺寸下与直接公式或框架 `scaled_dot_product_attention` 对照，并记录 dtype、掩码语义和容差。融合算子可能采用不同舍入顺序，不应要求逐位相等。
6. **资源测量**：分别报告前缀与解码、训练与推理，测量时间、峰值显存和缓存容量。只比较 FLOPs 不能判断 IO 感知实现是否更快。

这些测试覆盖的是接口和关键不变量，不证明模型质量。位置外推、长文检索、数值稳定性和端到端吞吐仍需在目标训练设置与硬件上评估。

## 2.10 本章小结

自注意力以查询、键、值三组投影实现内容寻址，通过缩放控制点积尺度，用 softmax 权重对值加权。无位置机制和位置相关掩码时，它对输入行置换等变，而非置换不变。多头在不同子空间并行计算，但不赋予每个头固定语义；位置编码补充顺序信息，RoPE 利用旋转使点积包含相对位移结构，频率调整本身不保证长度外推。

完整 block 由注意力、前馈网络、归一化和残差连接共同构成。Pre-LN 改善了许多深层训练设置中的稳定性，却不能推出普遍无需 warmup。一层主要计算同时包含 $O(n^2d)$ 的两两交互与 $O(nd^2)$ 的宽度相关项；显式分数存储、训练激活、IO 感知分块和推理缓存应分别分析。FlashAttention 保持精确注意力定义并避免物化完整矩阵，但不意味着浮点结果逐位相同或任何环境都加速。

自回归训练利用因果掩码同时计算多个位置，增量推理通过 KV cache 复用历史投影。可靠实现需要统一 shape、dtype 和掩码约定，合并因果与 padding 条件，处理空行，并用因果性、padding 一致性、增量等价和资源测量共同验证。

## 2.11 练习

### R：阅读理解

**R2-1** 为什么无位置编码的自注意力是置换等变而不是置换不变？加入因果掩码后，为什么不能直接沿用式（2-2）描述任意行置换？

**R2-2** 查询、键和值分别承担什么计算角色？为什么不能仅凭某个头的注意力图，就断定它固定负责指代关系或最终预测原因？

**R2-3** 比较 Pre-LN 与 Post-LN 的子层输入和残差路径。为什么“Pre-LN 在相关研究中降低 warmup 敏感性”不能改写为“Pre-LN 模型一律不需要学习率预热”？

**R2-4** FlashAttention 的“精确”指什么？分别从数学定义、浮点舍入、完整矩阵物化和运行时间四方面说明其含义与边界。

### C：计算或编程

**C2-1** 某查询对三个键的缩放后分数为 $[1,1,-\infty]$，值为二维向量且前两个分别为 $[2,0]$、$[0,2]$，第三个任意。计算注意力权重和输出，并说明第三个值为何不影响结果。

**C2-2** 设 $q,k\in\mathbb{R}^{64}$ 的分量满足式（2-6）的简化假设。计算未缩放和缩放后点积的方差与标准差；若每头维度改为 $128$，缩放因子应怎样变化？

**C2-3** 某层 $b=4$、$n=2048$、$d=1024$、$h=16$，采用标准 MHA 且 $d_k=d_v=d/h$。写出 $Q$ 和分数张量的形状，计算单个分数张量的元素数，以及 float16 下仅保存该张量的容量（用 MiB 表示）。

**C2-4** 某模型 $L=24$、$h=16$、$d_h=128$、$b=2$、$n=4096$，KV cache 使用 float16。按式（2-15）计算原始容量；若 KV 头数改为 $4$ 而查询头数不变，新容量是多少？还需增加哪些项目才能估计进程总显存？

### P：设计与探究

**P2-1** 为代码段 2-1 编写单元测试，覆盖全保留、上三角禁止、padding 与因果合并、整行禁止四种情况。再修改位置 $i$ 之后的输入并比较位置 $i$ 的输出，说明测试容差应如何随 dtype 设置。

**P2-2** 基于代码段 2-3 比较完整因果前向与逐 token 解码。加入 RoPE 后，分别使用正确绝对位置和每步从零开始的位置索引，观察差异并解释原因；不得把单次 loss 变化当作普遍性能结论。

**P2-3** 设计一个比较长度的实验，分别记录 $Q,K,V,O$ 投影与注意力交互的理论量级、端到端时间及峰值显存。说明如何区分 $n^2d$、$nd^2$ 和 IO 对测量结果的影响，并报告硬件、dtype 与内核配置。

**P2-4** 选择一种 RoPE 长度适配方案，提出不改变短上下文评估集的实验设计。除困惑度外，加入不同位置的信息检索或长文任务，并区分位置变换、继续训练、KV cache 容量与评测数据覆盖各自的贡献。

## 2.12 扩展阅读

- Ashish Vaswani et al.：*Attention Is All You Need*（2017）。提出以注意力为核心的 Transformer，给出缩放点积、多头、正弦位置编码及编码器—解码器结构。
- Jianlin Su et al.：*RoFormer: Enhanced Transformer with Rotary Position Embedding*（2021）。系统阐述旋转位置编码及其相对位置性质，是理解 RoPE 推导的主要文献。
- Tri Dao et al.：*FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness*（2022）。从 IO 复杂性出发介绍分块、在线 softmax 与不物化完整注意力矩阵的精确计算。
- Ruibin Xiong et al.：*On Layer Normalization in the Transformer Architecture*（2020）。分析 Post-LN 与 Pre-LN 的梯度和训练行为，可结合具体实验条件理解 warmup 结论。
- Peter Shaw、Jakob Uszkoreit、Ashish Vaswani：*Self-Attention with Relative Position Representations*（2018）。讨论在自注意力中显式表示相对位置的方法。
- Colin Raffel et al.：*Exploring the Limits of Transfer Learning with a Unified Text-to-Text Transformer*（2020）。其中 T5 的相对位置偏置实现可与绝对位置和 RoPE 对照。
- PyTorch 文档：`torch.nn.functional.scaled_dot_product_attention` 与 `torch.nn.MultiheadAttention`。使用时应核对当前版本的 shape、掩码方向、布尔值语义和后端选择，不把文档接口等同于本章参考实现。
