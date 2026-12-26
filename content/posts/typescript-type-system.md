---
title: TypeScript 类型系统：泛型、联合类型与类型收窄
slug: typescript-type-system
date: 2026-10-08
description: 类型不是注释，而是编译期可计算的约束。讲清泛型约束与推断、联合与交叉、类型收窄的控制流分析，以及 any/unknown、as 断言这些坑。
category: 前端开发
tags: [TypeScript, 类型系统, 前端]
---

JSON 里传回来的字段与声明的类型不符，编译器不会吭声，运行时却照样崩——断言只能让它停止报错，算不上验证。TypeScript 的类型在编译期参与计算，产物里却被全部擦掉，这个边界决定了哪些问题它管得了。这篇从结构化类型与联合交叉讲起，讲泛型约束与推断、控制流分析如何收窄类型，以及 any/unknown 与断言该怎么用。

## 类型是编译期的约束，运行时不存在

TS 编译后类型全部擦除，所以两件事必须分清：

- **编译期**：结构是否匹配、属性是否存在、是否覆盖了所有分支；
- **运行时**：数据真实长什么样，TS 管不了。

```ts
interface User { id: number; name: string }

// 编译通过，但运行时可能炸——因为 JSON 里的数据不受类型约束
const u = JSON.parse('{"id":"1"}') as User;
```

所以边界处（接口响应、`localStorage`、URL 参数、第三方库）必须做**运行时校验**，`as` 只是让编译器闭嘴，不是验证。

## 基础：结构化类型

TS 是**结构类型系统**：类型兼容性看「形状」而不是「名字」。

```ts
interface Point { x: number; y: number }
const p = { x: 1, y: 2, z: 3 };
const q: Point = p;   // OK，多出来的属性不影响
```

但**对象字面量**有额外的「多余属性检查」：

```ts
const r: Point = { x: 1, y: 2, z: 3 };  // 报错：对象字面量只能指定已知属性
```

`interface` 与 `type` 的差别也常被问到：`interface` 支持声明合并、可被 `extends`，适合描述对象；`type` 能表示联合、元组、条件类型，更灵活。二者在大多数场景可互换，公开 API 用 `interface` 更利于扩展。

## 联合与交叉

| 运算符 | 语义 | 典型用途 |
|---|---|---|
| `A \| B`（联合） | 是 A 或 B，取「或」 | 状态、字面量枚举、可空值 |
| `A & B`（交叉） | 同时满足 A 和 B，取「且」 | 合并配置、混入能力 |
| `A \| undefined` | 可缺省 | 可选值 |
| `never` | 空集，不可能出现 | 穷尽检查、过滤 |

```ts
type Status = 'idle' | 'loading' | 'success' | 'error';

// 交叉：把基础配置和覆盖项合并
type Config = BaseConfig & { timeout: number };
```

**坑：`interface` 的交叉可能产生冲突属性。** 两个接口同名字段类型不同，交叉后字段类型变成 `never`，用的时候才报错，不如用 `Omit` 显式排除。

## 泛型：约束与推断

泛型是「类型层面的参数」，用来表达「输入什么类型，输出就关联什么类型」。

```ts
// 没有泛型：信息丢失，只能 any
function firstAny(arr: any[]): any { return arr[0]; }

// 有泛型：类型被保留下来
function first<T>(arr: T[]): T | undefined {
  return arr[0];
}

const n = first([1, 2, 3]);        // number | undefined
const s = first(['a', 'b']);       // string | undefined
```

`extends` 用来加约束：

```ts
function pluck<T, K extends keyof T>(obj: T, keys: K[]): T[K][] {
  return keys.map((k) => obj[k]);
}

const user = { id: 1, name: 'ling', active: true };
pluck(user, ['id', 'name']);   // (number | string)[]
pluck(user, ['nope']);         // 报错：'nope' 不是 keyof User
```

`keyof T`、`T[K]`、`typeof`、条件类型 `T extends U ? X : Y`、映射类型 `{ [K in keyof T]: ... }` 组合起来能做很复杂的推导，但**别过度使用**：类型体操会让错误信息变得不可读。常见需求优先用内置工具类型：

```ts
Partial<User>          // 所有属性可选
Required<User>         // 所有属性必填
Readonly<User>         // 只读
Pick<User, 'id'>       // 挑几个
Omit<User, 'id'>       // 排除几个
Record<string, User>   // 键值映射
ReturnType<typeof fn>  // 函数返回值
Awaited<Promise<number>>  // number
```

## 类型收窄

收窄（narrowing）指编译器根据控制流判断「在这个分支里它一定是更具体的类型」。这是 TS 最实用的部分。

```ts
type Result =
  | { ok: true; data: string }
  | { ok: false; error: Error };

function handle(r: Result) {
  if (r.ok) {
    console.log(r.data);   // 收窄到成功分支
  } else {
    console.log(r.error);  // 收窄到失败分支
  }
}
```

常用收窄手段：

| 手段 | 例子 |
|---|---|
| `typeof` | `typeof x === 'string'` |
| `instanceof` | `err instanceof Error` |
| `in` | `'data' in r` |
| 判别属性（discriminant） | `r.ok` 为字面量 `true/false` |
| 相等比较 | `if (x === null)` |
| 自定义类型守卫 | `function isUser(x): x is User` |
| 断言函数 | `function assert(x): asserts x is User` |

自定义守卫的写法：

```ts
function isString(v: unknown): v is string {
  return typeof v === 'string';
}

function isUser(v: unknown): v is User {
  return typeof v === 'object' && v !== null && 'id' in v && 'name' in v;
}
```

注意：守卫的**返回类型必须写成 `v is T`**，光返回 `boolean` 编译器不会收窄。

## 穷尽检查

联合类型加 `never` 可以保证分支全覆盖，新增成员时编译器会报错：

```ts
function assertNever(x: never): never {
  throw new Error(`未处理的状态: ${JSON.stringify(x)}`);
}

function render(s: Status) {
  switch (s) {
    case 'idle': return '';
    case 'loading': return '加载中';
    case 'success': return '完成';
    case 'error': return '失败';
    default: return assertNever(s);   // 新增 Status 成员时会在这里报错
  }
}
```

## 声明文件与类型来源

第三方库的类型通常来自三个地方，优先级从高到低：

| 来源 | 位置 | 说明 |
|---|---|---|
| 库自带 | `package.json` 的 `types`/`exports` 指向 `.d.ts` | 最可靠 |
| DefinitelyTyped | `@types/xxx` | 社区维护，覆盖面广 |
| 自己补 | 项目内 `*.d.ts` | 库完全没有类型时用 |

自己补声明时，**模块声明必须与真实导出形状一致**：

```ts
// types/legacy-sdk.d.ts
declare module 'legacy-sdk' {
  export interface Options {
    appId: string;
    debug?: boolean;
  }
  export function init(opts: Options): void;
  export default { init };
}
```

注意 `declare module` 里的 `export` 是「声明」而不是「实现」，写错形状不会报错，但用的时候会得到错误的类型提示，比 `any` 更危险——因为它看起来是安全的。

`tsconfig.json` 里几个和类型严格度直接相关的开关，建议新项目全开：

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "exactOptionalPropertyTypes": true,
    "noFallthroughCasesInSwitch": true
  }
}
```

`strict` 是 `strictNullChecks`、`noImplicitAny`、`strictFunctionTypes` 等一组开关的总闸。迁移老项目时可以逐个打开，一次全开通常会产生成百上千个错误。

## 类型与运行时的边界

前面提过，类型在运行时不存在。这带来一个反直觉的结论：**TS 的类型系统无法保证数据的真实形状**。所有来自外部的数据都需要校验，常见方案是 Zod、Valibot、io-ts 这类「schema 即类型」的库：

```ts
import { z } from 'zod';

const UserSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string().email(),
});

type User = z.infer<typeof UserSchema>;   // 类型从 schema 推导出来

const raw: unknown = await res.json();
const user = UserSchema.parse(raw);        // 校验失败会抛错
```

好处是**单一来源**：改了 schema，类型自动跟着变，不会出现「类型声明和校验逻辑各写一遍、慢慢漂移」的问题。

另一个边界是 `JSON.parse` 返回 `any`，这会让后续代码全部失去检查。稳妥的写法是立刻收窄或者用 `unknown` 接住再校验：

```ts
const data: unknown = JSON.parse(text);
if (isUser(data)) {
  console.log(data.name);   // 到这里才安全
}
```

## 什么时候该用类型体操

TS 的类型系统是图灵完备的，能算出很复杂的类型，但**可读性比聪明更重要**。判断标准很简单：如果一个类型需要注释才能看懂，或者错误信息指向一堆 `&` 和 `extends` 的嵌套，就应该退回去写更朴素的类型。

几种「值得做」的场景：

- **库的公共 API**：`pluck`、`merge`、`pick` 这类工具函数，用泛型保留类型信息收益很大；
- **事件系统**：用映射类型把事件名映射到回调参数，能避免 `any`；
- **状态机**：用判别联合描述状态和合法转移；
- **ORM / 查询构造器**：从表结构推导出查询结果的类型。

「不值得做」的场景：为了省几个字把 `interface` 写成一行嵌套的条件类型；为了类型完美引入 `ts-toolbelt` 这类纯类型库；为了动态字段用 `keyof` 加一堆索引访问。这些地方用 `unknown` 加运行时校验往往更清晰。

```ts
// 值得：事件映射，回调参数自动推导
type Events = {
  click: { x: number; y: number };
  submit: { values: Record<string, string> };
};

function on<K extends keyof Events>(name: K, cb: (payload: Events[K]) => void) {
  /* ... */
}

on('click', (p) => p.x.toFixed());   // p 自动是 { x, y }
```

```ts
// 递归类型要慎用：能写，但有代价
type DeepPartial<T> = T extends object
  ? { [K in keyof T]?: DeepPartial<T[K]> }
  : T;
```

`DeepPartial` 这类递归类型很常见，但它遇到循环引用会报「type instantiation is excessively deep and possibly infinite」，IDE 提示也会明显变慢。如果只需要两层，写 `Partial<Pick<...>>` 反而更快更清楚。能用简单类型解决就别写递归。

## 常见坑

**`any` 会传染。** 一个 `any` 参与运算，结果还是 `any`，类型检查彻底失效。优先用 `unknown`，它是类型安全的顶层类型，必须先收窄才能用。

```ts
function log(v: unknown) {
  console.log(String(v));        // OK
  // v.toFixed(2);               // 报错：必须先判断类型
  if (typeof v === 'number') v.toFixed(2);
}
```

**`as` 断言掩盖错误。** `as unknown as X` 这种双重断言几乎总能绕过检查，等于放弃类型系统。

**非空断言 `!` 与可选链 `?.` 的误用。** `a!.b` 只是告诉编译器「我保证不为空」，运行时为 null 照样崩。

**类型和值的混淆。** `typeof` 在类型位置和值位置含义不同：类型位置 `typeof x` 取的是变量的类型，值位置 `typeof x` 返回字符串。

**`noUncheckedIndexedAccess` 值得开。** 打开后 `arr[0]` 的类型是 `T | undefined`，能挡住一类真实的下标越界 bug。

## 参考资料

- TypeScript 官方手册：Everyday Types、Narrowing、Generics、Utility Types
- TypeScript 官方文档：tsconfig Reference（`strict`、`noUncheckedIndexedAccess`）
- 《Programming TypeScript》（Boris Cherny）
- TypeScript 发布说明：4.x / 5.x 版本特性
