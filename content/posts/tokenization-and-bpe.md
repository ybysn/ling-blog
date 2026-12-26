---
title: 分词与 BPE：模型看到的不是字
slug: tokenization-and-bpe
date: 2026-10-26
description: 模型真正吃进去的是 token 而不是字，讲清 BPE、WordPiece、Unigram 三种分词算法的区别以及分词带来的工程陷阱。
category: AI 工程
tags: [分词, BPE, LLM]
---

发给模型的中文先被切成整数 ID，模型全程只认这些数字——分词器因此算模型的一部分，换掉它权重就对不上了。同一个词在不同算法下可能切成完全不同的片段，上下文长度与计费也跟着变。这篇对比 BPE、WordPiece 与 Unigram 的切分逻辑，讲 byte-level 的做法为什么重要，以及怎么排查分词带来的偏差。

## 模型看不到字符串

把一段中文发给模型之前，它先被切成一个个整数 ID。模型全程只处理这些 ID，输出也是 ID，最后再解码回文本。这意味着**分词器是模型的一部分**，换分词器等于换模型，权重完全对不上。

这个环节的直觉往往和实际差得很远。几个常见的事实：

- 一个汉字在多数现代分词器里是 1 个 token，但也可能因为 UTF-8 字节切分而变成 2 个以上，尤其是生僻字和 emoji。
- 一个英文单词可能被拆成多段：`unbelievable` 可能变成 `un` + `believ` + `able`。
- 同一个语义、不同语言的文本，token 数可能差好几倍。中文、日文这类表意文字通常在多数英文中心的分词器里更耗 token。

> 上下文长度、计费、吞吐量都以 token 为单位，不是以字符为单位。用字符数去估算一个中文文档的 token 数，误差可能达到 30% 以上。上线前应该用目标模型的 tokenizer 实际编码一遍，而不是靠经验公式。

## 三种主流分词算法

| 算法 | 训练方式 | 如何决定切分 | 代表模型 |
|---|---|---|---|
| BPE | 从字符开始，反复合并最高频的相邻对 | 按合并顺序贪心合并 | GPT 系列、Llama |
| WordPiece | 从字符开始，合并能提升语料似然的相邻对 | 用语言模型概率选合并，非纯频次 | BERT、DistilBERT |
| Unigram | 从大词表开始，迭代删除贡献最小的子词 | 概率模型，可为一段文本找最优切分 | T5、mBART |
| 字符/字节级 | 直接按字节或字符切 | 不学习合并 | GPT-2 的 byte-level BPE 混合方案 |

细节上，BPE 的核心循环只有两步：统计所有相邻 token 对的频次，合并频次最高的那一对，把新 token 加入词表，重复到词表达到目标大小。这个过程的输出是一个**有序的合并列表**，编码时按列表顺序依次应用合并规则。

```python
# 极简 BPE 训练示意（仅用于理解流程，非生产实现）
from collections import Counter

def train_bpe(words, num_merges):
    # words: list[list[str]]，每个词已拆成字符序列
    vocab = {tuple(w) for w in words}
    merges = []
    for _ in range(num_merges):
        pairs = Counter()
        for w in words:
            for a, b in zip(w, w[1:]):
                pairs[(a, b)] += 1
        if not pairs:
            break
        (a, b), _freq = pairs.most_common(1)[0]
        merges.append((a, b))
        # 在全部词里把 a,b 替换成 ab
        for i, w in enumerate(words):
            out, j = [], 0
            while j < len(w):
                if j + 1 < len(w) and w[j] == a and w[j + 1] == b:
                    out.append(a + b); j += 2
                else:
                    out.append(w[j]); j += 1
            words[i] = out
    return merges
```

真实的 BPE 实现不会这么朴素，但所有优化（预分词、缓存、按词频加权、增量统计）都不改变上面的合并逻辑。要注意的是：**合并的先后顺序就是优先级**，训练完成后这个顺序被固化进分词器，解码时反查即可。

## byte-level BPE 为什么重要

GPT-2 引入的 byte-level BPE 把所有文本先转成 UTF-8 字节序列，再做 BPE。好处是没有 UNK（未登录词）：

- 词表不需要覆盖所有字符，字节空间只有 256 个基础符号。
- emoji、罕见汉字、代码里的特殊符号都能被切成若干字节 token，而不是变成 `<unk>`。

代价是某些字符会被切成多段，一个汉字可能占 2-3 个 token，序列变长、推理变贵。

## 五个具体的设计问题

**1. 词表大小是权衡**

词表大，序列短、推理快，但嵌入矩阵变大、低频 token 训练不足；词表小，嵌入层省，序列变长。常见词表大小在 32K 到 150K 之间。

```text
词表 32K, 序列长度 100  ->  嵌入矩阵 32K × d
词表 128K, 序列长度 75  ->  嵌入矩阵 128K × d，显存占用增加 4 倍
```

> 词表与序列长度是跷跷板：扩大词表能压短序列、降低注意力的 O(n²) 成本，但嵌入层和输出层的 softmax 成本线性上升。这个平衡点取决于目标语言构成——纯英文场景和中文占比高的场景，最优词表大小并不相同。

**2. 空格与规范化**

不同分词器对前导空格的处理不同：有的把空格并入 token（`▁word`），有的把空格单独成 token。自己拼接 prompt 时，如果在一个 token 边界上手工插空格，可能切出意料之外的 token。同理，全角半角、繁简、大小写是否规范化，都会影响编码结果。

**3. 数字切分很糟糕**

模型对数字的算术能力弱，一部分原因就是分词：`1234` 可能被切成 `12` + `34`，也可能切成 `1` + `234`，模型看到的「数字概念」是割裂的。一些工作（如 tokenizer 层面的数字逐位切分）能改善算术表现，但会拉长序列。

**4. 停止符与特殊 token 混用**

`<|endoftext|>` 这类特殊 token 是词表里的普通 ID，如果你把它放进用户输入里，模型可能把它当作结束信号。同理，一些分词器对特殊 token 做转义，但自建 prompt 时容易绕过这层保护。

**5. 中文与多语言场景**

中文按字切分看起来「一格一字」很自然，但英文词往往一个 token 顶三四个字，导致中英混合文本的有效上下文利用率不对称。对中文为主的应用，选一个中文覆盖好的分词器（中文常用字都在词表内、不含大量拆字）比调参更能改善成本和效果。

## 怎么排查分词问题

一个很实用的习惯是：**遇到「模型莫名答错」时，先把 prompt 编码出来看看 token 长什么样**。

```python
from transformers import AutoTokenizer

tok = AutoTokenizer.from_pretrained("gpt2")
ids = tok.encode("unbelievable 数据预处理")
print(ids)
print(tok.convert_ids_to_tokens(ids))
print("token 数:", len(ids), "字符数:", len("unbelievable 数据预处理"))
```

看三件事：有没有 `<unk>`、有没有意外的碎片、token 数是否符合预期。如果是数值或代码类任务，还要检查换行、缩进、引号被切成了什么。

## 预分词与多语言词表

生产级分词器在 BPE 之前还会做一步预分词（pre-tokenization），也就是先用正则或规则把文本粗切成词，再在每个词内部做 BPE 合并。这样做有两个好处：合并不会跨词边界，避免出现「`the` 和下一个词的首字母被合并」这类怪事；同时统计和缓存都能按词粒度复用，编码速度大幅提升。

多语言场景下，词表分配是个政治问题。同样 128K 的词表，按语料占比分配，中文能分到的份额取决于训练语料里中文的占比。如果语料以英文为主，中文的常用词就会被切成碎片，同样的内容消耗更多 token。这也是为什么很多中文应用在英文模型上「又贵又慢」——不是模型不聪明，是分词器把中文切碎了。

一个可操作的验证方法：取一份你自己的典型业务文本，用候选模型的 tokenizer 分别编码，比较 token 数与序列长度。如果某个候选模型在你的文本上 token 数明显更少，它在成本和上下文利用率上就有优势。

## 常见坑

- **用字符数估算 token 数**：误差大，直接影响上下文截断和成本预算。
- **跨语言比较成本**：同一内容中文和英文的 token 数可能差 2 倍，按语言分别算。
- **在 token 边界上做字符串截断**：按字符截断会切碎 token，解码后变成乱码或半截字，应该用 tokenizer 的截断接口。
- **忽略 max_length 的截断方向**：默认往往截尾部，长 prompt 的关键指令被切掉，表现成「模型不听指令」。
- **换模型不换分词器**：迁移到另一个模型时，prompt 的长度、少样本示例数量都要重新按新 tokenizer 计算。

## 参考资料

- Sennrich et al., 2016：Neural Machine Translation of Rare Words with Subword Units
- Kudo & Richardson, 2018：SentencePiece: A simple and language independent subword tokenizer
- Radford et al., 2019：Language Models are Unsupervised Multitask Learners（GPT-2，byte-level BPE）
- Hugging Face 官方文档：Tokenizers / AutoTokenizer
