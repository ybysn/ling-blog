---
title: TypeScript 泛型与条件类型
slug: typescript-generics-infer
date: 2026-10-21
description: 泛型是类型层面的函数，条件类型是类型层面的分支。讲清泛型约束与推断、条件类型与 infer、映射类型与分布式条件类型，以及类型体操的边界。
category: 前端开发
tags: [TypeScript, 类型系统, 泛型]
---

一个函数若把参数类型写成 any，输入的信息在函数边界就丢掉了，调用方拿回的也是 any。泛型正是为了解决这件事：它是类型层面的函数，约束相当于参数校验，默认值相当于默认参数。这篇讲清条件类型与 infer 如何充当类型层面的分支、映射类型怎么批量改写形状，以及类型体操该在哪里停手。

## 泛型是类型的函数

`<T>` 就是参数，只不过这个参数在类型层面。理解这一点，很多语法就顺了：泛型约束 `<T extends X>` 相当于类型参数的「参数校验」，默认值 `<T = string>` 相当于默认参数。

```ts
// 没有泛型：返回类型只能写 any，调用方丢失信息
function firstAny(list: any[]): any {
  return list[0];
}

// 有泛型：输入什么类型，输出就保留什么类型
function first<T>(list: T[]): T | undefined {
  return list[0];
}

const a = first([1, 2, 3]);      // number | undefined
const b = first(['x', 'y']);     // string | undefined
```

泛型的价值是**在类型层面保持信息的传递**。库作者写一次，调用方拿到精确类型；如果写成 `any`，类型信息在函数边界就被丢掉了。

## 约束与推断

`extends` 在泛型里有两个含义要分清：约束（`<T extends U>`）和条件类型里的判断（`T extends U ? A : B`）。

```ts
// 约束：T 必须有 length 属性，所以函数体里可以安全访问
function longest<T extends { length: number }>(a: T, b: T): T {
  return a.length >= b.length ? a : b;
}

longest('hello', 'hi');   // 可以
longest([1, 2], [3]);     // 可以
// longest(1, 2);         // 报错：number 没有 length

// 约束还影响推断：传入字面量时会被收窄到约束范围
function pick<T extends object, K extends keyof T>(obj: T, key: K): T[K] {
  return obj[key];
}
const user = { id: 1, name: 'ling' };
const name = pick(user, 'name'); // string
// pick(user, 'age');            // 报错：'age' 不在 keyof T 里
```

`K extends keyof T` 配合返回值 `T[K]` 是最常用的模式：调用方拿到的类型精确到「某个字段的类型」，而不是 `any`。

> 泛型不是为了让函数「更通用」而存在的，是为了让函数在通用的同时不丢失类型信息。如果一个泛型参数在签名里只出现一次，那它多半可以被替换成具体类型。

## 条件类型与 infer

条件类型的形式是 `T extends U ? X : Y`，在类型层面做分支。真正的威力在于配合 `infer` 从类型里「提取」出子类型：

```ts
// 提取数组元素类型
type ElementOf<T> = T extends (infer U)[] ? U : never;

// 提取 Promise 的结果类型
type Awaited2<T> = T extends Promise<infer U> ? U : T;

// 提取函数返回值类型
type ReturnOf<T> = T extends (...args: any[]) => infer R ? R : never;

type A = ElementOf<string[]>;        // string
type B = Awaited2<Promise<number>>;  // number
type C = ReturnOf<() => boolean>;    // boolean
```

`infer U` 的意思是「这里有个类型，我不知道叫什么，先叫它 U」。它的位置决定了提取什么：放在返回值位置提取返回类型，放在参数位置提取参数类型，放在数组元素位置提取元素类型。

## 分布式条件类型

当条件类型作用在裸类型参数上、且传入的是联合类型时，TypeScript 会把联合类型拆开分别判断，再把结果合并：

```ts
type ToArray<T> = T extends unknown ? T[] : never;
type R = ToArray<string | number>; // string[] | number[]，而不是 (string | number)[]

// 用 [] 包一层可以阻止分发，得到联合后的数组
type ToArrayNoDist<T> = [T] extends [unknown] ? T[] : never;
type R2 = ToArrayNoDist<string | number>; // (string | number)[]
```

这个特性常被用来实现「排除某个类型」：

```ts
type Exclude2<T, U> = T extends U ? never : T;
type Only = Exclude2<'a' | 'b' | 'c', 'a' | 'b'>; // 'c'
```

标准库里的 `Exclude`、`Extract`、`NonNullable` 都是这么实现的。分发的副作用是：`T` 是 `never` 时结果也是 `never`，这在过滤联合类型时很顺手，但在做「空值检查」时容易踩坑。

## 映射类型与键重映射

映射类型遍历对象类型的键，生成新类型。`Partial`、`Required`、`Readonly`、`Pick`、`Omit` 都是映射类型的实例：

```ts
type MyPartial<T> = {
  [K in keyof T]?: T[K];
};

// 键重映射：加前缀、过滤键
type Getters<T> = {
  [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K];
};
type User = { id: number; name: string };
type UserGetters = Getters<User>;
// { getId: () => number; getName: () => string }
```

`as` 子句可以返回 `never` 来删除某个键，这是实现 `Omit` 的标准手法。`Capitalize` 这类内置字符串类型操作也常和键重映射一起用。

## 工程取舍

类型体操的能力很强，但要用在正确的地方：

| 场景 | 建议 |
|---|---|
| 库的公共 API | 值得投入，精确类型是使用体验的一部分 |
| 业务代码的组件 props | 适度，能从数据推导就别手写 |
| 类型工具函数 | 集中在 `types/` 目录，配测试 |
| 复杂类型报错信息 | 越复杂越难读，加注释说明意图 |
| 运行时逻辑 | 类型帮不上忙，别用类型替代校验 |

> 类型系统的目标不是「把所有东西都写进类型」，而是「让不该通过编译的代码通不过编译」。当类型写法复杂到没人看得懂，它就从保障变成了负债。

判断标准很朴素：如果一个类型工具只有作者能维护，团队里其他人改了业务代码就报错，那它带来的收益已经被维护成本抵消了。

## 类型守卫与类型谓词

泛型推断解决的是「输入决定输出」，运行时判断解决的是「运行时值决定类型」。两者常一起用：先写一个判断函数，再让编译器相信这个判断。

```ts
// 自定义类型谓词：返回值为 x is T，编译器据此收窄类型
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function join(list: unknown): string {
  if (isStringArray(list)) {
    return list.join(','); // 这里 list 被收窄为 string[]
  }
  throw new Error('not a string array');
}

// 泛型 + 守卫：判断某个 key 是否存在并保留键的类型
function hasKey<T extends object, K extends PropertyKey>(
  obj: T,
  key: K
): obj is T & Record<K, unknown> {
  return key in obj;
}
```

类型谓词的写法有个约定：返回类型写成 `x is T`，函数体里做真实的运行时判断。如果函数体只是 `return true`，那就是在骗编译器，比 `as` 更危险，因为它让错误在调用方看起来「已经被检查过」。

另一个高频场景是可辨识联合类型。给每个分支加一个字面量字段，用 `switch` 判断这个字段，编译器就能在每个分支里自动收窄：

```ts
type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

function unwrap<T>(r: Result<T>): T {
  if (r.ok) return r.value; // 这里 r 是 { ok: true; value: T }
  throw new Error(r.error); // 这里 r 是 { ok: false; error: string }
}
```

这种写法的收益在于：新增一个分支时，`switch` 里没处理的情况会被 `never` 检查抓出来。配合 `assertNever` 函数，可以让编译器保证穷尽处理。

## 什么时候该停手

类型体操的边界在哪里，可以用几个信号判断。写出来的类型超过五行还解释不清，就应该考虑换一种数据建模方式；类型报错信息里出现一长串展开后的结构，说明抽象层次太深，报错者看不出问题出在哪；同一种推导在多个地方重复实现，应该抽成共享的类型工具并加注释。

更根本的替代方案是改数据模型。很多「需要复杂类型推导」的场景，其实是因为运行时结构本身有歧义。把联合类型改成可辨识联合，把可选字段改成必填的判别字段，把嵌套的配置拍平成几层，类型自然就简单了。类型系统的复杂度上限往往由数据模型的复杂度决定，而不是由类型技巧决定。

> 好的类型设计是「让正确的写法自然而然地通过编译」，而不是「用复杂的类型阻止错误的写法」。前者写业务代码的人不需要理解类型实现，后者则要求所有人都掌握整套体操。

## 常见坑

- **`any` 与 `unknown` 混用**：`any` 会关闭检查并向外传播，`unknown` 要求先收窄再使用。`catch` 到的错误是 `unknown`，别直接标成 `any`。
- **`as` 断言代替收窄**：`as` 不做任何检查，写错了也不会报错。优先用类型守卫（`typeof`、`in`、`instanceof`、自定义 `x is T`）。
- **泛型参数只出现一次**：`function f<T>(x: T): void` 里的 `T` 没有约束也没有输出，等于 `any`。
- **条件类型的 `never` 分发**：`never` 会被分发成 `never`，做「类型过滤」时这是期望行为，做「类型计算」时可能导致结果消失。
- **递归类型过深**：深度递归的映射类型会触发 `Type instantiation is excessively deep`，需要拆层或加 `extends` 上限。
- **声明文件与实现不同步**：`.d.ts` 手写的类型和实现不一致，比没有类型更危险。

## 参考资料

- TypeScript 官方手册：Generics、Conditional Types、Mapped Types、Template Literal Types
- TypeScript 官方手册：Type Inference、Narrowing
- type-challenges（类型体操练习集，按难度分级）
- TypeScript Release Notes 2.8（条件类型与 `infer` 的引入说明）
