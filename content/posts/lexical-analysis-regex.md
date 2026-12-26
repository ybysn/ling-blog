---
title: 词法分析与有限自动机
slug: lexical-analysis-regex
date: 2026-08-16
description: 正则、NFA 与 DFA 的关系，子集构造与 Hopcroft 算法，以及手写词法分析器的实战要点。
category: 计算机基础
tags: [词法分析, 自动机, 编译原理]
---

编译器拿到一长串字符，第一件事是把它切成有类型的记号，让后面那一步不必再跟空白、注释和进制前缀纠缠。正则表达式、NFA、DFA 三者可以互相翻译，这条等价链就是「用一个式子描述一类记号，再自动生成识别器」的依据；从 NFA 到 DFA 的子集构造、状态最小化，再到最长匹配与优先级、错误如何报告，这些细节决定了生成出来的分析器能不能直接用。

## 词法分析器在做什么

词法分析是编译的第一个阶段：把字符流切成 token 流。`int count = 10;` 会被切成五个 token——关键字 `int`、标识符 `count`、等号、整数字面量 `10`、分号。切完后语法分析器面对的就是有类型的记号序列，不用再跟空白、注释、进制前缀纠缠。

token 通常用一个整数标签加可选的属性值表示：

```python
# 手写词法分析器的典型 token 表示
class Token:
    def __init__(self, kind, value, line, col):
        self.kind = kind    # 'ID', 'NUM', 'KW', 'OP', 'EOF' ...
        self.value = value
        self.line = line
        self.col = col

def lex(src):
    tokens = []
    i, line, col = 0, 1, 1
    while i < len(src):
        c = src[i]
        if c == '\n':
            i, line, col = i + 1, line + 1, 1
            continue
        if c.isspace():
            i, col = i + 1, col + 1
            continue
        if c.isalpha() or c == '_':
            j = i
            while j < len(src) and (src[j].isalnum() or src[j] == '_'):
                j += 1
            tokens.append(Token('ID', src[i:j], line, col))
            col += j - i
            i = j
            continue
        if c.isdigit():
            j = i
            while j < len(src) and src[j].isdigit():
                j += 1
            tokens.append(Token('NUM', src[i:j], line, col))
            col += j - i
            i = j
            continue
        tokens.append(Token('OP', c, line, col))
        i, col = i + 1, col + 1
    tokens.append(Token('EOF', None, line, col))
    return tokens
```

这段二十来行的代码就是大部分词法分析器的骨架：读字符、匹配模式、产出 token。剩下的问题是：这些"模式"如何形式化地描述和执行。答案是正则表达式与有限自动机。

## 正则表达式与自动机的等价性

词法的规则天然是正则的：标识符是"字母开头，后跟字母数字"、数字是"数字串"、注释是"斜杠星号到星号斜杠"。**正则表达式能表达的语言恰好就是有限自动机能识别的语言**——两者数学上等价（Kleene 定理）。这不是巧合：正则的三个运算（连接、选择、闭包）分别对应自动机的串联、分支、循环。

两类自动机：

- **NFA（非确定有限自动机）**：同一状态读同一字符可以有多条出边，甚至有不消耗字符的 ε 边。"猜测"着走，任何一条路接受就算接受。
- **DFA（确定有限自动机）**：每个状态读每个字符只有一条出边，执行路径唯一。

正则到自动机的标准流水线是 **Thompson 构造**：每个正则语法节点对应一个 NFA 片段，组合而成。例如正则 `(a|b)*c`：

```text
NFA（示意，ε 为空转移）：
        ε→(a分支)→
   →S ⟨            ⟩循环→ T --c--> [接受]
        ε→(b分支)→
```

一个实用的规模感：**Thompson 构造产生的 NFA 状态数与正则长度同阶（O(n)）**，转成 DFA 后最坏爆炸到 O(2^n)，但典型输入远没有那么坏。McNaughton-Yamada 构造（直接从正则产出 DFA 语法树后做子集构造）是另一条路线，lex 走这条路。

## 子集构造：NFA 变 DFA

NFA 没法直接高效执行（每步要维护可能状态集合），所以要转成 DFA。**子集构造**的核心思想：DFA 的每个状态代表 NFA 状态的一个子集——"NFA 可能处于的所有状态"。

```python
def nfa_to_dfa(nfa):
    start = frozenset(eps_closure(nfa, {nfa.start}))
    dfa_states = {start: 0}
    dfa = []
    worklist = [start]
    while worklist:
        S = worklist.pop()
        for c in ALPHABET:
            T = frozenset(move(nfa, S, c))          # S 经 c 能到的状态
            T = frozenset(eps_closure(nfa, T))       # 再补 ε 闭包
            if not T:
                continue
            if T not in dfa_states:
                dfa_states[T] = len(dfa_states)
                worklist.append(T)
        dfa.append(...)  # 记录 S --c--> T 的转移
    return dfa
```

DFA 执行是 O(输入长度) 的纯查表，这就是词法分析快的原因。代价是状态数可能爆炸：理论最坏 2^n，例如正则 `(a|b)*a(a|b)^{n-1}` 会生成指数级状态。实际工程中 Hopcroft 算法（O(n log n)）做 DFA 最小化，通常能把状态数压到一个很小的值，几十 KB 的状态表就能覆盖一门语言的全部词法。

## 匹配策略：最长匹配与优先级

实际词法分析不是"接受/拒绝"那么简单，同一份输入要套用几十条规则。两个决定行为的策略：

**最长匹配（maximal munch）**。读到 `foobar` 时，标识符规则匹配了整个词；读到 `3.14` 时，浮点规则比整数规则匹配得更长，选浮点。实现上 DFA 从当前状态走到底，记录最后一次经过接受状态的位置，回退到那里。这就是为什么 `x+++y` 在 C 里被切为 `x++ + y` 而不是 `x + ++y`——最长匹配到 `++` 就停了，两个加号凑不成三目。

**规则优先级**。输入 `if` 既可以匹配关键字也可以匹配标识符，两条规则匹配长度相同，按声明顺序取先者。lex/flex 里先写的规则优先，所以关键字规则写在标识符规则前面。这是 flex 初学者最常踩的坑：把 `[a-zA-Z_][a-zA-Z0-9_]*` 写在 `if` 前面，关键字全被当成标识符。

回溯问题也在这里出现：如果走到底都没碰到接受状态，要回退到最后一次接受位置。朴素的回退是一个字符一个字符回退并重跑；flex 预先用 DFA 反转算了每个状态的"最短回退路径"，避免性能陷阱。手写分析器时，处理 `..`（Rust 的范围运算符）、`1.0e+5`（科学计数法）这类边界时，最好写足单元测试，出错的全是这些角落。

## 词法错误的处理

自动机走进死胡同（没有出边）时报错。好一点的策略：

1. 报错时给出位置和已扫描的前缀，方便定位。
2. 出错后丢弃一个字符重新开始，让一次编译尽量多报几个错。
3. 对注释未闭合、字符串未闭合给出专门提示——这两个是真实代码里最常见的词法错误。

## 工程实践：手写还是生成器

两条路线各有地盘：

| 方案 | 代表 | 适合 | 代价 |
|---|---|---|---|
| 生成器 | flex、re2c、JFlex | 规则稳定、语言成熟 | 调试黑盒、定制难 |
| 手写 | Clang、V8、rustc | 需要精细错误恢复、性能 | 代码量大、易错 |

工业级编译器几乎都是手写。原因：编译时间很敏感，手写循环可比查表快；错误恢复逻辑（模板尖括号、宏展开位置追踪）深度耦合语法，生成器插不上手。写脚本语言解释器、配置解析器时，flex/re2c 依然高效。

用 Python 快速验证某个 token 化设计的正确性（上面的 lex 骨架），再决定要不要上生成器，是很务实的工作流。

另外一点容易被忽略：正则引擎的实现分两派。DFA 派（lex、re2）保证线性时间但不支持捕获组反向引用；回溯派（PCRE、Python re）支持各种花哨特性但最坏指数时间，构造一个 catastrophic backtracking（如 `(a+)+b` 对 `aaaaaaaaaaaaaaac`）就能把服务打挂。词法分析必须用 DFA 派思路，性能可预期是硬要求。

## 小结

词法分析是"正则的数学 + 工程的妥协"：正则描述模式，Thompson 构造和子集构造把模式变成可高效执行的 DFA，最长匹配和优先级规则把理论机器驯化成能处理真实语言的工具。规模上记住三件事：NFA 是 O(n)，DFA 最坏 O(2^n)，最小化后实际很小。写代码时记住三件事：关键字规则在前、边界输入写测试、性能敏感场景避开回溯式正则引擎。

## 参考资料

- 《编译原理》（龙书）· Aho, Lam, Sethi, Ullman，第 3 章（词法分析）
- Alfred V. Aho, Margaret J. Corasick · Efficient String Matching: An Aid to Bibliographic Search (1975)
- Russ Cox · Regular Expression Matching Can Be Simple And Fast（正则引擎实现系列文章）
- flex 手册 · The Fast Lexical Analyzer
