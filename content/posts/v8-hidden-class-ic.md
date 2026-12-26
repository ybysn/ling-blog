---
title: V8 引擎：隐藏类与内联缓存如何让 JS 变快
slug: v8-hidden-class-ic
date: 2026-10-18
description: 解释 V8 的隐藏类（Map）如何描述对象形状、内联缓存与多态内联如何加速属性访问，以及哪些写法会让对象退化成字典模式。
category: 编程语言
tags: [JavaScript, V8, 引擎]
---

JS 对象的属性可以随时增删，若每次都走哈希查找，访问速度会比静态语言的字段偏移慢一个量级。V8 的应对是让形状相同的对象共享一份隐藏类，再让属性访问点记住见过的形状。这篇讲清形状的转换路径如何依赖属性添加次序、内联缓存与多态内联怎么工作，以及哪些写法会把对象打回字典模式。

## 为什么动态语言需要隐藏类

JavaScript 对象是动态的：属性可以随时增删，类型也可以随时变。如果每次 `obj.x` 都要走一遍哈希表查找，性能会比静态语言的字段偏移访问慢一个量级。

V8 的做法是给每个对象关联一个**隐藏类**（Hidden Class，V8 源码里叫 `Map`）。它记录两件事：对象有哪些属性、每个属性在内存中的偏移量。对象本身只存属性值，形状信息放在共享的 Map 里。

关键性质是：**形状相同的对象共享同一个 Map**。这样 `obj.x` 可以编译成「从 Map 查到 x 的偏移，然后按固定偏移读内存」，和 C 结构体访问一样快。

| 概念 | 作用 | 谁持有 |
|---|---|---|
| Map（隐藏类） | 描述属性布局与类型 | 由构造函数/对象共享 |
| 属性存储 | 存放属性值的连续内存 | 每个对象 |
| DescriptorArray | 属性名到偏移的映射 | Map 内 |
| Transition 树 | 从「空形状」到具体形状的转换路径 | 全局，按属性名建索引 |
| Inline Cache | 记录某处访问见过的 Map | 每个属性访问字节码位置 |

> 隐藏类的收益完全来自「共享」：同一构造器创建的对象，如果按相同顺序添加属性，就共享同一棵 transition 树上的同一个 Map。反之，任何让形状分叉的写法都会摧毁这个前提。

## Transition 树与属性顺序

```javascript
class Point {
  constructor(x, y) {
    this.x = x;    // 空对象 -> {x}
    this.y = y;    // {x} -> {x, y}
  }
}

const a = new Point(1, 2);
const b = new Point(3, 4);
// a 和 b 共享同一个隐藏类，属性偏移一致

const c = {};
c.x = 1;
c.y = 2;      // 与 a、b 走同一条 transition 路径，形状相同

const d = {};
d.y = 2;
d.x = 1;      // 属性顺序不同 -> 不同的隐藏类
```

顺序不同就得到不同的 Map，这点很容易被忽略。JSON 解析、数据库返回的字段顺序不固定时，就会产生大量形状不同的对象，让内联缓存从单态变成多态甚至超多态。

```javascript
// 反模式：动态添加属性
function makeBad(n) {
  const obj = {};
  for (let i = 0; i < n; i++) obj['p' + i] = i;  // 每加一个属性都要新建 Map
  return obj;
}

// 正模式：构造器里一次性声明全部属性，或用对象字面量
function makeGood(x, y) {
  return { x, y };   // 字面量直接生成固定形状
}
```

## 内联缓存：把查找变成直接读取

内联缓存（Inline Cache，IC）解决的是「`obj.x` 这个表达式在不同的调用里遇到不同形状」的问题。它记录「上次访问时看到的 Map 和对应的偏移」，下次访问先比较 Map 是否相同：

- **单态（monomorphic）**：只有一种 Map，命中后就是一次比较加一次偏移读取，最快；
- **多态（polymorphic）**：见过 2 到 4 种 Map，逐个比较，稍慢；
- **超多态（megamorphic）**：超过阈值，退化成全局哈希查找，最慢。

```javascript
// 单态：所有对象形状相同，IC 命中率最高
function sumX(points) {
  let s = 0;
  for (const p of points) s += p.x;   // 这一行只会看到一个 Map
  return s;
}

// 多态：两种形状，IC 需要逐个比较
const mixed = [{ x: 1, y: 2 }, { x: 3, z: 4 }];
sumX(mixed);

// 超多态：形状各异，IC 退化
const noisy = Array.from({ length: 100 }, (_, i) => ({ ['k' + i]: i, x: i }));
sumX(noisy);
```

> 判断一个属性访问是否值得优化，标准不是「有没有用 `for` 循环」，而是「这个访问点的 Map 种类是否稳定」。稳定的单态访问，在 TurboFan 里可以被优化成真正的机器码偏移访问。

## 数组与元素种类

V8 对数组元素也做形状区分，称为**元素种类（elements kind）**，它决定元素是存成装箱值还是未装箱的机器数：

| 元素种类 | 含义 | 何时降级 |
|---|---|---|
| `PACKED_SMI_ELEMENTS` | 紧凑的小整数数组 | 最快 |
| `PACKED_DOUBLE_ELEMENTS` | 紧凑的双精度浮点 | 加入浮点数 |
| `PACKED_ELEMENTS` | 紧凑的对象引用 | 加入字符串或对象 |
| `HOLEY_SMI_ELEMENTS` | 有空洞的整数数组 | `delete` 或跳索引赋值 |
| `HOLEY_ELEMENTS` | 有空洞的对象数组 | 混合降级 |

这个设计的关键是**单向降级**：`PACKED_SMI` 一旦因为插入浮点数变成 `PACKED_DOUBLE`，就再也回不去了。所以「先建空数组再 push 各种类型」会让数组长期处于更慢的种类。

```javascript
const a = [1, 2, 3];        // PACKED_SMI_ELEMENTS
a.push(1.5);                // 变成 PACKED_DOUBLE_ELEMENTS，不可逆
a.push('x');                // 变成 PACKED_ELEMENTS

const b = new Array(100);   // HOLEY_SMI_ELEMENTS，一开始就有空洞
b[0] = 1;                   // 仍然是 HOLEY
```

工程上的启示是：**数组初始化时用字面量而不是 `new Array(n)`**，除非确实要预分配长度且能接受空洞带来的降级。

## 常见坑

**`delete` 删除属性。** `delete obj.x` 会把对象切到字典模式（dictionary mode），此后属性访问走哈希表，前面所有优化都失效。想「移除」属性，赋值为 `undefined` 或 `null` 更好；确实需要动态键值集合，就一开始用 `Map`。

**`Object.defineProperty` 动态加属性。** 定义 getter/setter 或不可枚举属性会让 V8 放弃隐藏类优化，退化成字典。需要访问器时用 `class` 的 getter/setter 语法，在类定义时就确定形状。

**`arguments` 对象被滥用。** 非严格模式下 `arguments` 与形参有映射关系，会让优化变得困难。现代代码应该用剩余参数 `...args`。

**在热点函数里用 `eval` 或 `with`。** 两者都会让作用域无法静态确定，相关函数直接被放弃优化。

**把对象当 Map 用。** 用 `obj[key] = value` 存动态数据（键来自用户输入），会导致形状不断变化。这类场景应该用 `Map` 或 `Object.create(null)`。

**误以为隐藏类可以手动控制。** 隐藏类是引擎实现细节，没有 API。能做的是「保持对象形状稳定」：构造器里一次性定义所有属性、避免运行期增删、避免类型混杂。

## 怎么观测

V8 提供了几个不用改代码就能看的工具：

```bash
# 查看优化与去优化过程
node --trace-opt --trace-deopt app.js

# 打印对象形状（隐藏类）与 transition
node --allow-natives-syntax -e "
  function P(x) { this.x = x; }
  const p = new P(1);
  %DebugPrint(p);
"

# 用 --print-opt-code 看 TurboFan 生成的机器码
node --print-opt-code --print-opt-code-filter=sumX app.js
```

`%DebugPrint` 需要 `--allow-natives-syntax`，输出里会包含 `map: 0x...` 和 `descriptors`，能直接看到属性偏移。浏览器里则可以用 DevTools 的 Memory 面板看对象的 `[[Prototype]]` 与形状，用 Performance 面板的「Deoptimization」标记定位去优化点。

## 工程上的取舍

这些优化大多是「免费」的：只要保持对象形状稳定，引擎自己会做好。真正需要工程师介入的地方有两处：

1. **数据结构选择**：动态键值对用 `Map`，固定字段用对象/类，不要用对象当字典。
2. **热路径稳定性**：一个被调用几百万次的函数，参数形状越单一越好。如果必须接受多种形状，考虑在入口处按形状分流成多个单态函数。

反过来，不要为了「讨好 V8」而写出反直觉的代码。隐藏类和内联缓存的收益在绝大多数业务代码里可以忽略，只有当 profile 明确显示某个属性访问点是瓶颈时，这些知识才有价值。

> 一条经验：形状稳定性问题几乎总是「用对象当字典」导致的。换成 `Map`，问题就消失了，不需要任何微优化。

## 参考资料

- V8 官方博客：Fast properties in V8、What is V8?（Hidden classes 与 Inline Caches 介绍）
- V8 官方文档：V8 Docs — Object shape、Elements kinds（`v8.dev/blog/elements-kinds`）
- Node.js 官方文档：V8 Command Line Options（`--trace-opt`、`--trace-deopt`、`--allow-natives-syntax`）
- Vyacheslav Egorov：Explaining JavaScript VMs in JavaScript — Inline Caches
