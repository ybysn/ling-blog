---
title: JavaScript 事件循环：宏任务、微任务与渲染时机
slug: event-loop
date: 2026-12-06
description: 用一个可手推的例子讲清事件循环：宏任务与微任务如何排队、微任务队列何时清空、渲染又在哪个间隙发生，以及常见的输出顺序坑。
category: 前端开发
tags: [JavaScript, 事件循环, 浏览器]
seeAlso: [browser-rendering-pipeline, web-vitals-performance, python-asyncio, go-scheduler-gmp]
aliases: [事件循环, 宏任务, 微任务]
---

十几行代码里混进同步调用、then 回调、排队用的微任务接口、帧回调和定时器，问输出顺序，能难住不少写了几年脚本的人。答案其实不玄：每个宏任务收尾时会把微任务清到多干净，浏览器又把绘制插在哪个空隙里。文章先把规则压成一张表，再一起把那个例子逐行推完，之后补上 await 的实质、服务端那套循环的差别，以及一次执行太久该怎么切片让出主线程。

## 单线程 + 事件循环

JavaScript 只有一个主线程执行用户代码，之所以不卡死，是因为用了事件循环模型：主线程不断从任务队列里取任务执行，执行完再取下一个。

一次循环（tick）大致是这样：

1. 从**宏任务队列**取一个任务执行（script 整体、`setTimeout`、`setInterval`、I/O、UI 事件）；
2. 执行过程中产生的**微任务**全部入微任务队列；
3. 当前宏任务结束后，**清空整个微任务队列**（清空过程中新产生的微任务也要一起处理）；
4. 如果这次循环需要渲染，浏览器执行渲染（样式、布局、绘制）；
5. 如果 `requestAnimationFrame` 有回调，在渲染前执行；
6. 回到第 1 步。

关键点：**每个宏任务结束后都会清空微任务队列**，而不是等所有宏任务跑完。微任务清空后才轮到渲染。

## 一张表区分宏任务与微任务

| 类别 | 典型来源 | 执行时机 |
|---|---|---|
| 宏任务 | `script` 整体、`setTimeout`、`setInterval`、`MessageChannel`、I/O、点击事件 | 每轮循环取一个 |
| 微任务 | `Promise.then/catch/finally`、`queueMicrotask`、`MutationObserver`、`await` 之后的续体 | 当前宏任务末尾全部清空 |
| 渲染相关 | `requestAnimationFrame` | 渲染之前，每帧一次 |

注意 `requestAnimationFrame` 不属于宏任务队列也不属于微任务队列，它在**渲染阶段**执行，所以只在浏览器准备渲染时才会被调用，页面隐藏时基本不触发。

## 手推一个输出顺序

```js
console.log('1');

setTimeout(() => console.log('2'), 0);

Promise.resolve().then(() => console.log('3'));

queueMicrotask(() => console.log('4'));

requestAnimationFrame(() => console.log('5'));

(async () => {
  console.log('6');
  await null;
  console.log('7');
})();

console.log('8');
```

输出顺序：`1 6 8 3 4 7 5 2`。

推导过程：

- 同步代码先跑：`1`、`6`（async 函数立即执行到 `await`），`8`。
- `await null` 相当于 `Promise.resolve(null).then(续体)`，所以 `7` 是一个微任务。
- 微任务按入队顺序执行：`3`、`4`、`7`。
- 微任务清空后进入渲染阶段，`rAF` 的 `5` 在这里执行。
- 最后回到宏任务队列，`setTimeout` 的 `2` 执行。

如果页面不可见，`rAF` 可能根本不执行，那 `5` 就永远不会打印。这也说明 `rAF` 不能被当作定时器使用。

## 微任务里再排微任务

```js
Promise.resolve().then(() => {
  console.log('A');
  Promise.resolve().then(() => console.log('B'));
});

setTimeout(() => console.log('C'), 0);

Promise.resolve().then(() => console.log('D'));
```

输出是 `A D B C`。因为清空微任务队列时，新入队的微任务会在本轮继续被处理，直到队列为空——这也是**微任务饥饿**的成因：在微任务里递归排队，会永久占用线程，`setTimeout` 永远轮不到，渲染也做不了。

## async/await 的本质

`await` 后面的代码会被放进微任务：

```js
async function foo() {
  console.log('start');
  await bar();
  console.log('after bar');   // 微任务
}

async function bar() {
  console.log('bar');
  return 1;
}
```

`bar()` 是同步执行的（`await` 表达式先求值），所以 `start`、`bar` 同步输出，`after bar` 进微任务。很多人以为 `await` 会「挂起整个函数立刻让出」，其实只是把后续代码包装成回调。

一个实用推论：**`await` 之后代码执行时机比 `Promise.then` 晚一点但不是"慢一个宏任务"**，它和 `.then` 一样都是微任务，只是入队时机不同。

## Node.js 的差异

Node.js 的事件循环由 libuv 实现，分成多个阶段：`timers` → `pending callbacks` → `idle/prepare` → `poll` → `check` → `close callbacks`，每个阶段之间清空微任务（`process.nextTick` 队列优先于 Promise 微任务）。

所以 `setTimeout(fn, 0)` 和 `setImmediate(fn)` 的先后顺序在主模块里是**不确定的**，取决于进入循环时定时器是否已到期；但在 I/O 回调里调用时，`setImmediate` 一定先执行。

| 特性 | 浏览器 | Node.js |
|---|---|---|
| 微任务 API | `queueMicrotask` | `queueMicrotask`、`process.nextTick`（优先级更高） |
| 帧回调 | `requestAnimationFrame` | 无 |
| 循环阶段 | 单宏任务 + 渲染 | 多阶段循环 |

## 渲染时机：一帧里发生了什么

事件循环的一轮里，只有「需要渲染」的时候才真正走渲染流程。浏览器会尽量按屏幕刷新率渲染，但如果两次循环之间什么都没变，它可以跳过渲染。这个「需要渲染」的判断标准是：DOM 或样式被修改了、有 `rAF` 回调、有滚轮或输入事件等待处理、页面尺寸变了。

一帧内部的顺序大致是：

1. 处理用户输入事件（click、pointermove 等）；
2. 执行 `requestAnimationFrame` 回调；
3. 样式计算 → 布局 → 绘制；
4. 合成到屏幕；
5. 空闲时执行 `requestIdleCallback`（不保证执行）。

由此可以推出几个实践结论：

**动画必须用 `rAF`，不能用 `setTimeout(fn, 16)`。** 定时器不知道屏幕什么时候刷新，容易在错误的时间点改样式，导致掉帧或者两次修改落在同一帧里被合并。`rAF` 与渲染同步，回调里的样式修改一定能在这一帧画出来。

```js
let x = 0;
function step() {
  x = (x + 2) % 400;
  box.style.transform = `translateX(${x}px)`;
  if (x !== 0) requestAnimationFrame(step);
}
requestAnimationFrame(step);
```

**`rAF` 回调里不要做重活。** 这个阶段是同步的，超过 10ms 就会挤掉后面的样式和布局时间，直接掉帧。大量计算应该前置到 Worker，或者拆成多帧执行。

**不要用 `rAF` 做节流。** 它是「每帧执行」，不是「每 N 毫秒执行」，在 120Hz 屏幕上频率会翻倍。做节流要用时间戳判断：

```js
let last = 0;
function onScroll() {
  const now = performance.now();
  if (now - last < 100) return;
  last = now;
  doSomething();
}
```

## 长任务与分片

单次执行超过 50ms 的任务被定义为**长任务**，会阻塞输入响应和渲染。一段 300ms 的同步计算，用户在这期间点按钮是没反应的。

解决办法是把大循环切成分片，每片之间让出主线程：

```js
function processInChunks(items, handle, chunkSize = 1000) {
  let i = 0;
  function run() {
    const end = Math.min(i + chunkSize, items.length);
    for (; i < end; i++) handle(items[i]);
    if (i < items.length) {
      // 让出主线程：宏任务方式，浏览器有机会渲染
      setTimeout(run, 0);
    }
  }
  run();
}
```

为什么用 `setTimeout` 而不是 `queueMicrotask`：微任务会在当前宏任务结束前全部清空，用它分片等于没有分片，渲染依然被饿死。现代浏览器还可以用 `scheduler.postTask` 或者 `scheduler.yield()`，能更好地表达优先级。

`requestIdleCallback` 适合「不着急但要做」的工作（比如上报统计、预取数据），它只在帧末空闲时执行，不适合必须尽快完成的任务，而且 Safari 的支持起步较晚，要做兼容处理。

## 实践中的坑

**坑一：`setTimeout(fn, 0)` 不是立刻执行。** 规范规定最小延迟 4ms（嵌套超过 5 层后），而且它要排在所有微任务、渲染之后。

**坑二：用微任务做批量处理会饿死渲染。** 如果要在循环里处理大量数据，宁可拆成多个宏任务（用 `setTimeout` 或 `MessageChannel` 分片），保证中间有渲染机会。

**坑三：`MutationObserver` 回调是微任务**，修改 DOM 后不要指望它同步更新。

**坑四：`Promise.then` 里的异常不会中断后续队列**，但会产生未处理拒绝警告，记得写 `catch`。

**坑五：以为 `await` 会让出线程给渲染。** `await` 只把后续代码变成微任务，它不会让浏览器渲染，也不会让其他宏任务插进来。真正的「让出」得靠宏任务或者 `scheduler.yield()`。

**坑六：在微任务里改 DOM 并期待立刻看到效果。** 微任务清空后才进入渲染，所以连续的微任务修改会被合并成一次渲染，这其实是好事。但如果微任务链太长，渲染会被推迟到这一轮循环结束，页面表现就是「卡住」。

**坑七：把 `requestAnimationFrame` 当成 60fps 定时器。** 页面切到后台时浏览器会停止触发 `rAF`，用它做倒计时或心跳会停摆；而且高刷屏上频率是 120Hz。计时用 `performance.now()` 加时间差校正，而不是累加固定增量。

## 参考资料

- HTML Standard：Event loops（"processing model" 一节）
- MDN：Event loop、In depth: Microtasks and the JavaScript runtime environment
- Node.js 官方文档：The Node.js Event Loop
- Jake Archibald：Tasks, microtasks, queues and schedules
