---
title: 结构化输出与 JSON Schema 约束
slug: structured-output-json-schema
date: 2026-10-17
description: 让模型稳定输出合法 JSON：从提示词约束到 Schema 校验、函数调用与约束解码，以及失败重试的处理。
category: AI 工程
tags: [结构化输出, JSONSchema, LLM]
---

单次调用有 95% 的成功率听起来不错，可一条链路里调五次，全部成功的概率只剩七成多。模型会在 JSON 前后加解释、用代码块包裹、把数字写成字符串，这些都不能靠一句「请输出 JSON」解决。这篇把保障分成提示、校验、约束三层，讲清 Schema 怎么定义、校验失败如何重试、约束解码为什么能在生成时排除非法 token，以及它与工具调用、流式输出的关系。

## 为什么「请输出 JSON」不可靠

在 prompt 里写「请用 JSON 格式输出」能工作，但成功率不是 100%。常见失败形态：

- 前后带解释文字：`好的，结果如下：{"a": 1}`
- 用 Markdown 代码块包裹
- 字段名拼错或自造字段
- 类型错：该是数字的地方给了字符串 `"3"`
- 缺字段、多字段
- 数值被写成中文或带单位
- 数组被写成单个对象

单次成功率 95% 听起来不错，但一条链路里调用 5 次，全部成功的概率就是 0.95⁵ ≈ 77%。这就是为什么结构化输出必须当工程问题处理，而不是当提示词技巧。

## 三层保障

| 层次 | 手段 | 成本 | 可靠性 |
|---|---|---|---|
| 提示层 | 在 prompt 里给 Schema 与示例 | 最低 | 中，靠模型自觉 |
| 校验层 | 程序用 JSON Schema 校验并重试 | 低 | 高，但多一次调用 |
| 约束层 | 解码时限制可选 token | 中 | 最高，需模型/框架支持 |

正确的组合是：**用约束层保证格式，用校验层兜底语义，用提示层说明业务规则**。三层不是替代关系。

## Schema 定义

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["summary", "severity", "affected_services"],
  "properties": {
    "summary": {"type": "string", "maxLength": 200},
    "severity": {"type": "string", "enum": ["low", "medium", "high"]},
    "affected_services": {
      "type": "array",
      "items": {"type": "string"},
      "maxItems": 10
    },
    "confidence": {"type": "number", "minimum": 0, "maximum": 1}
  }
}
```

几个容易被忽略的约束：

- **`additionalProperties: false`**：不开这个，模型会自由发挥加字段。开它能显著减少噪音。
- **`enum` 优于描述**：想让模型从固定选项里选，就用 enum，比在 description 里写「只能是 low/medium/high」可靠得多。
- **`required` 要克制**：所有字段都 required 会让模型在信息不足时编造。不确定的字段应该允许缺失或给 null。
- **别依赖复杂嵌套**：三层以上的嵌套结构和 `anyOf`、`$ref` 组合，不同实现的支持程度差异很大。

> JSON Schema 的能力远大于多数模型结构化输出功能所支持的子集。用之前先查实现的支持范围：有些只支持 type/properties/required/enum/items，不支持 minimum/maxLength/anyOf/递归引用。把不支持的约束留在提示词或校验层，否则可能报错或约束被静默忽略。

## 校验与重试

```python
import json
from jsonschema import validate, ValidationError

def extract_structured(llm, prompt, schema, max_retries=2):
    messages = [{"role": "user", "content": prompt}]
    for attempt in range(max_retries + 1):
        raw = llm.chat(messages)
        try:
            data = json.loads(raw)
            validate(instance=data, schema=schema)
            return data
        except (json.JSONDecodeError, ValidationError) as exc:
            if attempt == max_retries:
                raise
            messages += [
                {"role": "assistant", "content": raw},
                {"role": "user", "content": f"输出不合法：{exc}。请只输出符合 Schema 的 JSON，不要有任何其它文本。"},
            ]
```

重试的三个要点：

1. **把错误信息回传**：`ValidationError` 的 message 里有具体哪个字段不符，比笼统说「格式错了」有效得多。
2. **限制重试次数**：两次够了。第三次成功概率很低，继续重试只是烧钱。
3. **记录失败样本**：哪些 prompt 总失败、哪个字段总缺，是改进 Schema 或提示词的最佳线索。

## 约束解码的原理

约束解码（constrained decoding）在采样时直接干预：维护一个「当前状态合法的下一个 token 集合」，把其它 token 的概率置零，再正常采样。

对于 JSON，做法是把 Schema 编译成一个有限状态机或下推自动机：

```text
状态示例（简化）：
  期望 '{'      -> 只允许 token "{"
  期望 key 名   -> 只允许 '"summary"' / '"severity"' / ...
  期望 ':'      -> 只允许 ":"
  severity 值   -> 只允许 '"low"' / '"medium"' / '"high"'
  期望 '}'      -> 只允许 "}"
```

实现上有两个方向：

- **语法级约束**：只保证是合法 JSON，不管字段是否符合 Schema。
- **Schema 级约束**：把 Schema 编译成语法，逐 token 限制，保证输出必然符合 Schema。

后者更强，但有两个副作用必须知道：

> 强制约束会扭曲概率分布。模型原本想说的内容和约束要求的格式不一致时，它会被迫选一个「合法但更差」的 token，而且这种扭曲会累积。工程上表现为：约束后的输出格式完美，但内容质量比自由生成再解析更差。缓解办法是把 Schema 设计得贴近任务的自然输出形态，别让模型为了填字段而编造。

另外，**约束解码的等价性不成立**：`enum` 里只允许三个值时，模型如果原本想表达「极高」却只能选 high，语义被压缩了。所以枚举的粒度要和业务的真实区分度匹配。

## 与工具调用的关系

函数调用（tool calling）本质就是一次结构化输出：模型输出 `{name, arguments}`，其中 arguments 按工具的 JSON Schema 约束。理解这一点后，很多实践可以互相借用：

- 想让模型「必须调用某个工具」，就强制指定 tool_choice，等价于强制输出那个 Schema。
- 工具参数校验失败的处理，和 JSON 校验失败的处理是同一套逻辑。
- 需要模型输出多个并列对象，用「调用一个接受数组参数的工具」比让模型自由生成数组更稳。

## 把 Schema 设计好

Schema 不只是校验规则，它同时是**给模型看的接口文档**。几个实用原则：

- **字段名用英文、语义明确**：`severity` 比 `level` 好，`affected_services` 比 `services` 好。字段名本身会影响模型填什么。
- **一个字段只表达一件事**：把「是否紧急」和「紧急原因」塞进同一个字符串，后面要拆就得重新调模型。
- **扁平优先**：两层结构够用就别做三层。嵌套越深，模型漏填和错层的概率越高。
- **值域尽量小**：能用 enum 就不用自由文本，能用整数区间就不用自然语言描述范围。约束越具体，模型越不容易跑偏。
- **description 写清楚「填什么」而不是「这是什么」**：`"用户唯一标识，形如 U12345"` 比 `"用户ID"` 有用得多。

对于字段多、嵌套深的 Schema，还有一个折中方案：**分两步输出**。第一次只让模型输出关键字段（比如分类结果加摘要），第二次针对需要细节的部分再单独结构化一次。每次的 Schema 更小更简单，成功率反而更高，代价是多一次调用。

## 流式与部分结果

结构化输出如果要流式返回，会遇到「JSON 不完整」的问题：流到一半的 `{"summary": "订单` 无法解析。工程上的做法有两种：

- **等待完整**：不流式，拿到完整响应再解析。实现最简单，但首字节延迟高。
- **增量解析**：用支持部分解析的库（如流式 JSON 解析器）按到达顺序吐出已完成字段。适合长文本字段（比如 summary 很长）的场景，用户能边生成边看到。

要注意的是，部分解析出来的对象一定是不完整的，下游逻辑要能处理字段缺失，不能假设「解析出 summary 就代表整个对象可用」。

## 常见坑

- **只在 prompt 里要求格式**：一次 95% 成功，链路里就会频繁失败。
- **不设 `additionalProperties: false`**：多出来的字段会让下游解析器报错或静默忽略，后者更危险。
- **把业务规则塞进 Schema**：比如「severity 为 high 时 affected_services 至少 3 个」，JSON Schema 能表达但很多实现不支持，应该放在程序校验里。
- **用 `null` 与省略混用**：有的字段是 null、有的字段不存在，下游要处理两种缺失形态，统一约定一种。
- **忽略 token 上限**：长 Schema 会占掉可观的输出预算，`max_tokens` 太小会把 JSON 截断成半个对象。
- **重试时把原输出和错误一起塞进上下文但不清理历史**：多轮重试后上下文迅速膨胀，应该在重试时重置为单轮。
- **假设约束保证语义正确**：格式合法但内容胡说，Schema 管不了。

## 参考资料

- JSON Schema 规范：json-schema.org（Draft 2020-12）
- OpenAI 官方文档：Structured Outputs / JSON mode
- Willard & Louf, 2023：Efficient Guided Generation for Large Language Models
- Geng et al., 2023：Grammar-Constrained Decoding for Structured NLP Tasks without Finetuning
