---
title: 单元测试：FIRST 原则与可测试代码
slug: unit-testing-principles
date: 2026-11-14
description: FIRST 五条原则约束了什么？如何用依赖注入与纯函数让代码可测，以及测试替身、断言与覆盖率的用法。
category: 工程实践
tags: [单元测试, 测试, 工程实践]
---

如果测试跑不通、只能靠人盯着输出判断，那它已经起不到保护作用了。单元测试的价值不在证明代码正确，而在改动时第一时间告诉你哪里坏了。这篇用 FIRST 五条原则约束测试的形态，讲依赖注入、纯函数与清晰边界如何让代码变得可测，以及测试替身、断言与覆盖率的用法。

## 单元测试在测什么

单元测试验证的是**一个函数或一个类在给定输入下的行为**，它不启动数据库、不发真实 HTTP 请求、不依赖当前时间。它的价值不在于「证明代码正确」，而在于**在改动代码时快速告诉你哪里坏了**。

一条好测试的判定标准很朴素：失败时，你能立刻知道是哪段逻辑出了问题。

## FIRST 原则

| 字母 | 含义 | 具体要求 |
|---|---|---|
| F | Fast 快速 | 整个单测套件应在秒级完成，慢的会没人跑 |
| I | Independent 独立 | 用例之间互不影响，可任意顺序、单独执行 |
| R | Repeatable 可重复 | 任何环境、任何时间跑结果一致 |
| S | Self-validating 自验证 | 自动判定通过或失败，不靠人看输出 |
| T | Timely 及时 | 和产品代码同时写，而不是事后补 |

其中最容易违反的是 **I** 和 **R**：

- 违反独立：上一个用例往全局缓存写了数据，下一个用例读到脏数据；用固定端口、固定临时文件路径。
- 违反可重复：依赖 `datetime.now()`、依赖网络、依赖测试执行顺序、依赖随机数。

```python
# 违反可重复：结果随运行时间变化
def test_expire():
    assert is_expired(created_at=datetime.now() - timedelta(days=8))

# 可重复：把「现在」作为参数传入
def test_expire():
    now = datetime(2026, 11, 14, 12, 0)
    assert is_expired(created_at=datetime(2026, 11, 1), now=now)
```

把时间、随机数、ID 生成器当成**外部依赖注入**，是让测试可重复最有效的一招。

## 让代码可测：三个手法

### 1. 依赖注入

不可测的代码长这样：函数内部直接 `new` 一个数据库连接。

```python
# 难测：函数内部自己构造依赖
def create_user(email):
    conn = psycopg2.connect(os.environ["DATABASE_URL"])
    conn.execute("INSERT INTO users(email) VALUES (%s)", (email,))
    send_mail(email, "welcome")
    return conn.lastrowid
```

改成从外部传入依赖，测试时可以换成假的实现：

```python
def create_user(email, *, repo, mailer):
    user_id = repo.insert_user(email)
    mailer.send(email, "welcome")
    return user_id

# 测试
class FakeRepo:
    def __init__(self):
        self.inserted = []
    def insert_user(self, email):
        self.inserted.append(email)
        return 1

class FakeMailer:
    def __init__(self):
        self.sent = []
    def send(self, to, subject):
        self.sent.append((to, subject))

def test_create_user():
    repo, mailer = FakeRepo(), FakeMailer()
    assert create_user("a@b.com", repo=repo, mailer=mailer) == 1
    assert repo.inserted == ["a@b.com"]
    assert mailer.sent == [("a@b.com", "welcome")]
```

依赖注入不需要框架，只需要**把构造依赖的动作移到函数外面**。

### 2. 纯函数优先

同样的输入永远得到同样的输出、不修改外部状态，这种函数不需要任何测试替身，测试成本最低。把业务规则从「读写数据库 + 发通知」的流程里剥离出来，写成纯函数，是最划算的重构。

### 3. 边界清晰

一个函数如果同时做参数校验、业务计算、持久化、发消息，那么测试任何一个方面都要准备一整套环境。拆成三层之后，每层都能独立测试。

## 测试替身的五种类型

Mock 是个被滥用的词，实际上替身分五种（Meszaros 的分类）：

| 类型 | 作用 | 例子 |
|---|---|---|
| Stub 桩 | 提供预设的返回值 | `get_rate.return_value = 0.2` |
| Spy 间谍 | 记录调用，事后断言 | 记录 `send` 被调用了几次 |
| Mock 模拟 | 预设期望，不符合就失败 | `mailer.send.assert_called_once()` |
| Fake 假实现 | 轻量可用实现 | 内存版 repository |
| Dummy 占位 | 只为填参数 | `None` |

**优先用 Fake 而不是 Mock**。Fake 是真实逻辑的简化实现（比如内存字典替代数据库），不会因为实现细节变化而失效；Mock 断言的是「调用了哪个方法、参数是什么」，一旦重构就把测试一起弄坏。

判断标准：如果测试里出现大量 `assert_called_with`，说明测试在验证**实现方式**而不是**行为**。

## 断言与命名

```python
def test_discount_applies_only_when_amount_over_threshold():
    assert calc_discount(99) == 0
    assert calc_discount(100) == 10
```

命名模式建议用 `test_<行为>_<条件>_<预期>`，读测试名就能知道规格。一个测试只验证一个概念：把三个断言塞进一个用例，第一个失败后面的就看不到。

对浮点数用 `pytest.approx`，对异常用 `pytest.raises`：

```python
import pytest

def test_divide_by_zero_raises():
    with pytest.raises(ZeroDivisionError, match="division by zero"):
        divide(1, 0)
```

## 覆盖率该怎么用

覆盖率是**发现盲区**的工具，不是目标。90% 覆盖率但断言全是 `assert result is not None` 的测试，实际保护力接近于零。

正确用法：

- 看**未覆盖的分支**，尤其是错误路径。
- 覆盖率下降时追问原因，而不是把它当成 KPI。
- 不对「不需要测的代码」（生成代码、简单 getter、框架胶水）追求覆盖。

## 参数化与夹具

同一段逻辑有多种输入组合时，不要复制粘贴用例，用参数化：

```python
import pytest

@pytest.mark.parametrize("raw, expected", [
    ("13800138000", True),
    ("1380013800", False),    # 少一位
    ("12800138000", False),   # 第二位不在 3-9
    ("", False),              # 空串
    ("13800138000 ", False),  # 尾随空格
])
def test_phone_validation(raw, expected):
    assert is_valid_phone(raw) is expected
```

参数化的好处是失败报告直接指出是哪组数据挂了，而不是笼统的「断言失败」。

夹具（fixture）用来准备和清理测试环境，关键是**每个用例一份干净状态**：

```python
@pytest.fixture
def db():
    conn = create_in_memory_db()
    conn.migrate()
    yield conn
    conn.close()
```

默认的 `function` 作用域每个用例都会重建，保证独立。把作用域改成 `module` 或 `session` 能提速，但会引入共享状态，只在确认用例不修改它时才这么做。这是「快」和「独立」之间最典型的权衡。

## 测试命名与组织

推荐的目录结构是**测试文件与被测文件同名同层级**，或用 `tests/` 镜像源码目录：

```text
src/
  billing/
    discount.py
    invoice.py
tests/
  billing/
    test_discount.py
    test_invoice.py
```

测试文件里按「场景」分组，一组一个测试类或一个注释小节。命名上不要写 `test_1`、`test_case2`，而要写清条件和预期：

```python
def test_discount_returns_zero_when_amount_below_threshold(): ...
def test_discount_applies_ten_percent_at_exactly_threshold(): ...
```

把这两个名字并排看，就能知道边界是 `>= 100` 还是 `> 100`。这比任何注释都有效。

## 什么时候不该写单元测试

单测不是越多越好。以下几类代码写单测的投入产出比很低：

- **框架胶水代码**：路由注册、依赖装配。一条端到端冒烟测试比十个单测有用。
- **第三方库的封装**：你测的其实是别人的库，除非封装里有自己的逻辑。
- **纯数据结构**：只有字段没有行为的 DTO，测它等于测 getter。
- **还在探索的方案**：需求随时会推翻，等接口稳定再补测试。

反过来，**最该写单测的地方**是：包含复杂条件分支的业务规则、边界密集的数值计算、曾经出过 bug 的代码（回归测试）、被多处复用的工具函数。

## 从可测性反推设计

「这代码没法测」通常不是测试的问题，而是设计的信号：

| 症状 | 设计问题 | 改法 |
|---|---|---|
| 测试要连真实数据库 | 依赖在函数内部创建 | 依赖注入 |
| 测试要跑 3 秒 | 单元太大，做了太多事 | 拆分职责 |
| 断言要读私有属性 | 行为没有可观测的输出 | 让结果显式返回 |
| 需要 mock 六个对象 | 扇出太高，违反单一职责 | 拆成小模块 |
| 结果随时间变化 | 时间/随机源未注入 | 显式传参 |

写测试的过程其实是在**逼着代码变好**。如果一段代码的测试写起来极其痛苦，先重构再写测试，通常比硬着头皮写一堆 mock 更划算。

## 常见反模式

- **测试内部实现**：断言私有方法的调用顺序，重构即碎。
- **过度 mock**：mock 了数据库、HTTP、时间、文件系统，最后测试只剩下验证 mock 的配置。
- **共享可变状态**：模块级 list 被多个用例修改，执行顺序一变就失败。
- **为了通过而改断言**：测试失败时先改期望值，而不是先想清楚哪个是对的。
- **测试里写睡眠**：`time.sleep(2)` 等异步结果，既慢又不稳定，应该用等待条件或事件通知。

## 参考资料

- Kent Beck：《测试驱动开发》
- 《单元测试的艺术》，Roy Osherove
- pytest 官方文档：Parametrize、Fixtures、Monkeypatch
- Martin Fowler：Mocks Aren't Stubs
