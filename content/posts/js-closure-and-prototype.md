---
title: 闭包与原型链：JavaScript 的两个核心概念
slug: js-closure-and-prototype
date: 2026-09-22
description: 闭包为什么能记住外层变量、词法作用域与循环变量的经典坑、原型链如何实现继承与属性查找，以及 class 语法糖背后的本质。
category: 编程语言
tags: [JavaScript, 闭包, 原型链]
---

一个函数被返回出去以后，它还能记住当初定义时所在的那批变量；一个对象上找不到的属性，会沿着一条隐形的链往上问。这两件事分别是闭包与原型链，也是 JavaScript 里最常被背下定义、却最少被真正理解的部分。循环里绑定的变量为何总取到最后一个值、原型指针到底谁指向谁、class 语法糖底下发生了什么，把作用域与属性查找这两条线索接上就都能解释。

## 作用域决定一切

JavaScript 用**词法作用域**：函数能访问哪些变量，在函数**定义**时就确定了，和在哪里调用无关。

```js
const x = 'global';

function outer() {
  const x = 'outer';
  function inner() {
    console.log(x);   // 打印 'outer'，取定义位置的作用域链
  }
  return inner;
}

const fn = outer();
fn();   // 'outer'
```

作用域链在函数创建时就固定下来：`inner` 的作用域链是「`inner` 的活动对象 → `outer` 的活动对象 → 全局对象」。函数被返回后，只要它还在被引用，这条链上的变量就不能被回收——这就是闭包。

## 闭包的定义与本质

**闭包 = 函数 + 它创建时所在的作用域链**。任何函数都是闭包（至少在概念上），只是只有「函数逃逸出定义作用域后仍访问外部变量」时，我们才感知到它。

```js
function makeCounter() {
  let count = 0;
  return {
    inc: () => ++count,
    get: () => count,
  };
}

const c = makeCounter();
c.inc();
c.inc();
console.log(c.get());   // 2
```

`count` 本应在 `makeCounter` 返回后消失，但因为 `inc` 和 `get` 的闭包引用着它，它被保留下来，并且**两个方法共享同一个 `count`**——因为它们闭包的是同一份作用域。

## 闭包的两个常见坑

**坑一：循环里用 `var`。**

```js
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log(i));   // 3 3 3
}
```

`var` 是函数作用域，三个回调闭包的是**同一个 `i`**，等到执行时循环已经结束，`i` 已经是 3。解决办法：

```js
// 方案一：let 每次迭代创建新的绑定
for (let i = 0; i < 3; i++) {
  setTimeout(() => console.log(i));   // 0 1 2
}

// 方案二：IIFE 传参固定值
for (var i = 0; i < 3; i++) {
  (function (j) {
    setTimeout(() => console.log(j));  // 0 1 2
  })(i);
}
```

**坑二：闭包持有大对象导致内存泄漏。**

```js
function attach(el) {
  const hugeData = new Array(1e6).fill('*');
  el.addEventListener('click', () => {
    console.log(hugeData.length);   // 事件不解绑，hugeData 就永远活着
  });
}
```

闭包捕获的是**整个作用域**（在 V8 里按变量粒度优化，但语义上你应假设被引用即保留）。长期存活的对象（DOM 节点、定时器、全局缓存）上的闭包，要在不再需要时解绑或置空。

## 原型链：属性查找机制

JavaScript 的对象有一个内部链接指向另一个对象，称为**原型**。访问属性时：

1. 先查对象自身属性；
2. 没有则查原型；
3. 原型没有则继续查原型的原型，直到 `null` 结束。

```js
const animal = { eats: true };
const rabbit = Object.create(animal);
rabbit.jumps = true;

console.log(rabbit.jumps);   // 自身属性
console.log(rabbit.eats);    // 来自原型
console.log(rabbit.toString); // 来自 Object.prototype
```

这条查找路径就是原型链。`Object.prototype` 的原型是 `null`，链到此为止。

## 构造函数、prototype 与 __proto__

三者关系最容易绕晕，记住这个对应：

| 名称 | 归属 | 含义 |
|---|---|---|
| `prototype` | 函数 | 构造函数独有的对象，用于给实例共享方法 |
| `__proto__`（`[[Prototype]]`） | 对象 | 指向该对象的原型 |
| `constructor` | prototype 对象 | 指回构造函数 |

```js
function Person(name) {
  this.name = name;
}
Person.prototype.greet = function () {
  console.log(`hi, ${this.name}`);
};

const p = new Person('ling');
p.greet();                                   // 继承自 Person.prototype
console.log(p.__proto__ === Person.prototype);          // true
console.log(Person.prototype.constructor === Person);   // true
console.log(Object.getPrototypeOf(p) === Person.prototype); // true
```

`new` 做了四件事：创建空对象、把它的 `__proto__` 指向构造函数的 `prototype`、以它为 `this` 执行构造函数、返回对象（若构造函数返回对象则以返回值为准）。

`__proto__` 是历史遗留的访问器，现代代码用 `Object.getPrototypeOf` / `Object.setPrototypeOf`。**不要在生产代码里频繁 `setPrototypeOf`**，会破坏引擎的隐藏类优化。

## 用原型链实现继承

ES5 时代的组合继承写法：

```js
function Student(name, grade) {
  Person.call(this, name);     // 借用构造函数继承实例属性
  this.grade = grade;
}
Student.prototype = Object.create(Person.prototype);
Student.prototype.constructor = Student;   // 修复 constructor 指向
```

ES6 的 `class` 只是语法糖，本质还是原型：

```js
class Person {
  constructor(name) { this.name = name; }
  greet() { console.log(`hi, ${this.name}`); }
  static create(name) { return new Person(name); }
}

class Student extends Person {
  constructor(name, grade) {
    super(name);
    this.grade = grade;
  }
}
```

区别在于：`class` 声明的方法**不可枚举**、不会挂到实例上；`class` 必须用 `new` 调用，否则抛错；`extends` 还会处理 `super` 与静态方法继承。用 `typeof Person === 'function'` 就能看出它仍是函数。

## class 的常见坑

**方法提取后丢失 this。**

```js
class Button {
  constructor(label) { this.label = label; }
  onClick() { console.log(this.label); }
}
const b = new Button('提交');
const handler = b.onClick;
handler();   // TypeError: this 是 undefined（严格模式）

// 三种修法
element.addEventListener('click', b.onClick.bind(b));
element.addEventListener('click', () => b.onClick());
// 或者把方法写成类字段箭头函数（每实例一份，不共享）
```

**箭头函数不能用作构造函数**，因为它没有 `this` 绑定，也没有 `prototype`。

**箭头函数的 `this` 是词法的**，取定义时的外层 `this`，在类方法里写箭头函数回调可以避免 `this` 丢失。

## 两者如何配合

`class` 里所有实例共享原型上的方法，所以**不要把每个实例都需要的数据放原型上**（除了常量），否则会被所有实例共享；而实例自己的状态放在构造函数里。

```js
class Cache {
  constructor() {
    this.map = new Map();       // 每个实例独立
  }
  get size() { return this.map.size; }   // 共享方法
}
```

一个实践建议：用 `Object.hasOwn(obj, key)`（不要用 `obj.hasOwnProperty`）判断自身属性，避免原型上同名属性的干扰，也避免 `Object.create(null)` 的坑。

## 两者在真实代码里的样子

闭包和原型链经常一起出现，理解它们能解释很多「看起来奇怪」的现象。

**防抖/节流函数返回闭包。** 每次调用 `debounce` 都创建一个独立的作用域，闭包里的 `timer` 互不干扰：

```js
function debounce(fn, wait = 300) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}
```

这里 `fn.apply(this, args)` 保留调用时的 `this`，而 `timer` 通过闭包在多次调用之间共享——两个特性缺一不可。

**模块模式：用闭包模拟私有变量。** 在 ES Module 之前，IIFE 加闭包是唯一的封装手段：

```js
const store = (function () {
  let state = {};                        // 外部访问不到
  return {
    set(k, v) { state[k] = v; },
    get(k) { return state[k]; },
  };
})();
```

ES Module 的顶层变量天然就是模块私有，所以现代代码里这种写法已经少见，但库作者仍用它避免打包后暴露内部变量。

**类数组对象借用数组方法。** `arguments`、`NodeList` 不是真数组，但它们有 `length` 和下标，可以直接借用 `Array.prototype` 上的方法：

```js
const nodes = document.querySelectorAll('div');
const list = Array.prototype.slice.call(nodes);
// 更现代的写法
const list2 = Array.from(nodes);
const list3 = [...nodes];
```

这能成立是因为 `slice` 只依赖 `length` 和下标属性，不检查原型。理解了原型链上的方法查找，就明白为什么这种「跨类型借用」在 JS 里可行。

**判断属性的来源。** 排查「这个属性哪来的」时，`in` 和 `hasOwnProperty` 的差别很关键：

```js
const obj = { a: 1 };
console.log('a' in obj);                    // true，自身
console.log('toString' in obj);             // true，来自原型链
console.log(Object.hasOwn(obj, 'toString')); // false，只在自身查找
```

写 `for...in` 遍历时，它也会遍历到原型链上可枚举的属性，所以要么加 `hasOwn` 过滤，要么直接用 `Object.keys` / `Object.entries`。

## 内存与性能视角

引擎对闭包的处理比「整个作用域都保留」精细得多。V8 会做**上下文分配分析**：只有被内部函数实际引用的变量才会被放进堆上的 `Context` 对象，没被引用的局部变量仍然随栈帧销毁。

```js
function make() {
  const used = '我会被保留';
  const unused = new Array(1e6).fill(0);   // 没被闭包引用
  return () => used;                        // unused 不会被保留
}
```

所以「闭包一定导致大对象泄漏」是误解，真正的问题是**闭包引用了不该引用的东西**，比如在循环里捕获了一个大数组，或者回调里引用了整个 `this`。

排查这类问题，Chrome DevTools 的 Memory 面板可以做堆快照对比，看 `(closure)` 节点下挂着什么。常见泄漏模式：

- 全局变量或模块级缓存持有 DOM 节点；
- `setInterval` 的回调闭包引用大对象，但没有 `clearInterval`；
- 事件监听绑定在长期存活的元素上，回调里引用了临时数据；
- Promise 链里挂着的 `then` 回调长期未释放（比如一个永远不 resolve 的 Promise 持有上下文）。

原型链的性能影响主要在**属性查找深度**。原型链很深的对象，访问属性时引擎要逐层向上查找；不过现代引擎会缓存「隐藏类」和属性位置，正常深度（2–4 层）几乎没有感知差异。真正需要注意的是**别在循环里做 `delete`**，它会破坏对象的隐藏类，把后续属性访问拖成慢路径。需要「删键」的场景用 `Map`，或者把值设为 `null`/`undefined`。

## 参考资料

- MDN：Closures、Inheritance and the prototype chain、Classes
- ECMAScript 规范：Lexical Environments、Ordinary Object Internal Methods
- 《你不知道的 JavaScript》（上卷）：作用域与闭包、this 与对象原型
- 《JavaScript 高级程序设计》（第 4 版）第 4、6、8 章
