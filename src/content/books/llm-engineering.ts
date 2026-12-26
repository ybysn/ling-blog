import type { Book } from '@/lib/books';

/** 《大语言模型工程》：模型计算、检索、工具调用与评测组成可验证的系统。 */
export const llmEngineeringBook: Book = {
  slug: 'llm-engineering',
  title: '大语言模型工程',
  subtitle: '从 token 与注意力到检索、工具调用和可验证的模型系统',
  category: 'AI 工程',
  audience:
    '适合具备 Python 基础、接触过基本线性代数与 Web 服务开发的读者。建议先读前两部分建立模型计算和检索的边界，再进入生成、工具与评测。书中接口用于解释设计约束，具体模型、协议和服务的能力以对应版本的官方文档为准。',
  preface: [
    '大语言模型系统并不是一次文本请求加上一次文本响应。输入先被转换为 token，经多层表示计算产生下一个 token 的分布；外部数据、工具执行、状态管理和结果校验又把这个概率模型嵌入真实应用。每一层都有自己的输入契约、失败方式和评价指标。',
    '本书从分词和 Transformer 开始，经推理与参数高效适配，进入向量检索、检索增强生成和结构化输出，最后讨论工具协议、安全边界与评测。顺序对应信息的流动，也对应故障定位所需的层次：召回不足不能仅靠改写提示词弥补，工具执行失败也不能归结为生成质量问题。',
    '模型行为具有分布性，工程保证则必须明确可检验。本书区分模型倾向、协议约束与程序强制：JSON Schema 可以约束输出结构，权限系统可以限制工具能力，但提示词本身不能充当安全边界。评测结论应连同数据集、采样参数、基线与统计不确定性一起理解。',
  ],
  references: [
    { title: 'Attention Is All You Need', author: 'Ashish Vaswani 等', note: 'Transformer、缩放点积注意力与位置编码的原始论文' },
    { title: 'Speech and Language Processing, 3rd ed. draft', author: 'Daniel Jurafsky, James H. Martin', note: '分词、语言模型、Transformer 与评测的公开教材草稿' },
    { title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks', author: 'Patrick Lewis 等', note: '检索增强生成的代表性研究' },
    { title: 'FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness', author: 'Tri Dao 等', note: '精确注意力的 IO 感知实现' },
    { title: 'JSON Schema、Model Context Protocol 与 OpenTelemetry 规范', author: '各规范维护组织', note: '结构化数据、工具集成和观测信号的规范来源' },
  ],
  parts: [
    {
      title: '第一部分 表示与计算',
      subtitle: '从文本编码、表示变换到推理与适配',
      chapters: [
        { slug: 'tokenization-and-bpe', title: '分词与 BPE：文本如何成为模型输入' },
        { slug: 'transformer-attention-mechanics', title: 'Transformer 与自注意力机制' },
        { slug: 'llm-inference-kv-cache', title: '自回归推理与 KV Cache' },
        { slug: 'lora-and-fine-tuning', title: 'LoRA 与参数高效微调' },
        { slug: 'quantization-and-distillation', title: '量化与蒸馏：模型压缩的两条路径' },
      ],
    },
    {
      title: '第二部分 检索与表示',
      subtitle: '语义编码、候选召回与结果排序',
      chapters: [
        { slug: 'embedding-and-vector-search', title: 'Embedding 与向量检索' },
        { slug: 'vector-index-hnsw-ivf', title: '近似最近邻索引：HNSW 与 IVF' },
        { slug: 'rerank-and-hybrid-search', title: '混合检索与重排' },
        { slug: 'rag-architecture', title: '检索增强生成：从语料到回答' },
      ],
    },
    {
      title: '第三部分 生成与工具',
      subtitle: '输入契约、输出约束与可控执行',
      chapters: [
        { slug: 'prompt-engineering-basics', title: '提示词设计：任务、约束与示例' },
        { slug: 'structured-output-json-schema', title: '结构化输出与 JSON Schema' },
        { slug: 'function-calling-and-agents', title: '函数调用：从模型请求到程序执行' },
        { slug: 'agent-tool-use-loop', title: 'Agent 的工具调用循环' },
        { slug: 'mcp-protocol', title: '模型上下文协议：资源、工具与传输' },
      ],
    },
    {
      title: '第四部分 可信性与评价',
      subtitle: '不可信上下文、系统防护与可复现评测',
      chapters: [
        { slug: 'prompt-injection-defense', title: '提示注入与分层防护' },
        { slug: 'eval-and-benchmark', title: '模型评测：数据集、指标与统计判断' },
      ],
    },
  ],
};
