---
title: Hooks 闭包陷阱与依赖数组
slug: hooks-closure-pitfalls
date: 2026-10-26
description: 函数组件每次渲染都是一个新闭包，effect 与回调捕获的是当次渲染的变量。讲清过期闭包的成因、依赖数组的语义，以及 useRef 与函数式更新这两类解法。
category: 前端开发
tags: [React, Hooks, 闭包]
---

定时器每秒都在跑，界面却卡在 1，日志里永远打印 0——这不是 React 出了错，而是函数组件每渲染一次就新建一批局部变量和回调，而 effect 把其中一份留了下来。依赖数组常被误解成「控制什么时候执行」，其实它声明的是这个 effect 依赖哪些外部值。这篇讲过期闭包的三种形态、两类解法（函数式更新与 useRef），也说明拆分 effect 往往比凑依赖更管用。

## 每次渲染都是一个新闭包

函数组件就是普通函数。每渲染一次，函数执行一遍，里面的所有局部变量都重新创建一遍，函数体内定义的回调也都重新创建一遍，并且各自绑定到这一次执行的作用域上。

```js
function Counter() {
  const count = 0; // 假设本次渲染 count 为 0
  const log = () => console.log(count); // 这个 log 永远打印 0
  return log;
}
```

这不是 React 的特性，是 JavaScript 闭包的正常行为。问题出在 React 把某个渲染的结果**留了下来**——交给事件监听、交给定时器、交给 `useEffect`——留的其实是那一次渲染的闭包。

## 过期闭包的三种典型形态

| 形态 | 症状 | 根因 |
|---|---|---|
| 定时器 / 订阅里读状态 | 一直读到第一次的值 | effect 只执行了一次，闭包锁在首次渲染 |
| `useEffect` 依赖不写全 | 读到旧的 props 或 state | 同上，依赖数组没让 effect 重建 |
| `setState` 基于旧值累加 | 只加了一次，或加了奇怪的数 | 闭包里 `count` 是旧值，应该用函数式更新 |

最经典的例子：

```js
function Timer() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      console.log(count); // 永远是 0
      setCount(count + 1); // 每次都从 0 变 1，界面卡在 1
    }, 1000);
    return () => clearInterval(id);
  }, []); // 空依赖：effect 只在挂载时跑一次

  // 等价于 JSX：return <span>{count}</span>
  return React.createElement('span', null, count);
}
```

`[]` 让 effect 只在挂载时执行，回调里的 `count` 被永久锁在挂载那次渲染的值上。定时器每秒都在跑，读到的却是同一份旧数据。

## 依赖数组的语义

依赖数组不是「告诉 React 什么时候跑」，而是「告诉 React 这个 effect 用到了哪些外部值」。语义是声明式的：effect 内部引用的所有响应式值（props、state、由它们派生的值、组件内定义的函数），都应该出现在依赖里。

| 写法 | 语义 |
|---|---|
| 不写第二个参数 | 每次渲染后都执行清理与重建 |
| `[]` | 只在挂载后执行一次，卸载时清理 |
| `[a, b]` | 任一项按 `Object.is` 比较不相等时重建 |
| 放了每次新建的对象 / 函数 | 等价于每次渲染都重建，`[]` 的意图失效 |

> 依赖数组里少写一项，等于声明「这个 effect 不关心这个值的变化」。React 会照做，然后你会在某个 console.log 里看到它骗了你。

需要说明的是，数组长度变化、以及依赖项用 `Object.is` 比较。这意味着 `{ a: 1 }` 每次都是新对象，`() => {}` 每次都是新函数，`[1, 2]` 每次都是新数组，它们永远不相等。

## 解法一：函数式更新

如果新状态只依赖旧状态，就不要在闭包里读它，交给 `setState` 的回调参数：

```js
useEffect(() => {
  const id = setInterval(() => {
    setCount((c) => c + 1); // c 由 React 传入最新值，不经过闭包
  }, 1000);
  return () => clearInterval(id);
}, []); // 依赖里不再需要 count
```

`useReducer` 同理，`dispatch` 的引用是稳定的，action 里不携带从闭包读到的状态时，就可以放心写空依赖。

## 解法二：useRef 存最新值

当 effect 里必须读最新状态，又不想因为状态变化重建整个订阅（重建意味着断开重连、重新请求），可以用 ref 做一个「最新值槽」：

```js
function useLatest(value) {
  const ref = useRef(value);
  ref.current = value; // 每次渲染都更新，不触发渲染
  return ref;
}

function Chat({ roomId }) {
  const roomIdRef = useLatest(roomId);
  const [messages, setMessages] = useState([]);

  useEffect(() => {
    const socket = connect();
    socket.on('message', (msg) => {
      // 读 ref.current 而不是闭包里的 roomId，始终是最新值
      if (msg.room === roomIdRef.current) setMessages((list) => [...list, msg]);
    });
    return () => socket.close();
  }, []); // 只在挂载时连一次

  // 等价于 JSX：return <List data={messages} />
  return React.createElement(List, { data: messages });
}
```

代价是：ref 的变化不参与渲染，也不参与依赖比较。它把「同步」责任交回了你自己，读 ref 的地方无法从依赖数组里获得正确性保证。这是一个逃生口，不是默认写法。

> ref 能解决闭包问题，但代价是把声明式的依赖关系换成了手动的时序控制。能用函数式更新解决的，不要用 ref。

## 清理函数里也会踩坑

清理函数同样捕获当次渲染的闭包。订阅类 effect 里，如果清理依赖了某个 props，那个 props 必须出现在依赖里，否则清理的是「上一次的订阅」而不是当前的：

```js
useEffect(() => {
  const sub = store.subscribe(id, handle);
  return () => {
    store.unsubscribe(id, handle); // id 必须是本次渲染的 id
  };
}, [id]); // 漏掉 id，就会拿新 id 去取消旧订阅
```

React 18 的 `StrictMode` 会刻意「挂载 → 清理 → 再挂载」执行两次，就是为了把这类清理不彻底的代码暴露出来。看到重复请求或重复绑定，先检查清理逻辑，而不是把 `StrictMode` 关掉。

## 依赖数组的常见坑

- **把对象、数组、函数放进依赖**：每次渲染都是新引用，effect 疯狂重建。解法是把它们移到 effect 内部创建，或用 `useMemo` / `useCallback` 稳定引用。
- **用 `eslint-disable-next-line` 关掉依赖检查**：大多数时候被关掉的正是 bug 所在。确实要豁免时，注释里写清为什么。
- **在 effect 里 `setState` 引发循环**：依赖里放了 state，effect 里又 `setState` 出一个新对象，就会无限循环。此时要重新审视：这个派生值是否根本不该是 state。
- **依赖写全了反而更慢**：比如 effect 里读 `theme` 只为了取一个颜色，把 `theme` 提成依赖会让整个请求重发。正确的做法是把颜色计算放到 effect 外面，或把 effect 拆成两个。

## 拆分 effect 比凑依赖更有效

一个 effect 里塞了多个不相关的职责，依赖数组就会变成这些职责的并集，任何一项变化都让整段逻辑重跑。正确做法是按职责拆：

```js
// 差：一个 effect 干两件事，任一依赖变化都导致两件事重跑
useEffect(() => {
  document.title = `${user.name} 的笔记`;
  fetchNotes(user.id).then(setNotes);
}, [user.name, user.id]);

// 好：各自独立，改标题不会重新拉数据
useEffect(() => {
  document.title = `${user.name} 的笔记`;
}, [user.name]);

useEffect(() => {
  let cancelled = false;
  fetchNotes(user.id).then((list) => {
    if (!cancelled) setNotes(list); // 处理竞态：旧请求返回时丢弃结果
  });
  return () => {
    cancelled = true;
  };
}, [user.id]);
```

竞态是另一个高频坑：`user.id` 从 1 变到 2，两个请求同时在飞，谁后回来谁覆盖。上面的 `cancelled` 标志只解决了「丢弃过期结果」，更完整的做法是 `AbortController`，或者把请求交给 React Query 这类库来管缓存与去重。

## 事件处理里的同一件事

闭包陷阱不只出现在 effect 里。给原生 DOM 加监听、给第三方图表库传回调、把函数存进数组等待调用，都会把「当时那次渲染」的上下文固定下来：

```js
useEffect(() => {
  const onResize = () => setWidth(window.innerWidth);
  window.addEventListener('resize', onResize);
  return () => window.removeEventListener('resize', onResize);
}, []); // 这里用函数式更新，所以空依赖是安全的
```

这个写法之所以安全，是因为回调里没有读任何外部变量。判断标准始终是同一条：回调里出现了哪些会随渲染变化的值，它们就得出现在依赖里，或者改用函数式更新与 ref。

React 提供的事件处理函数不存在这个问题：`onClick={handleClick}` 每次渲染都会换成新的函数，React 更新的是 props 而不是缓存旧的监听。真正被缓存的是 effect 内部创建的东西。

## 要不要「把所有依赖写全」

社区里长期存在两种声音：一种坚持依赖必须写全，缺一项就是 bug；另一种抱怨写全之后 effect 频繁重建，于是到处用 ref 绕开。两种说法都对了一半。

写全依赖是正确性的底线：漏依赖带来的问题往往不是立刻报错，而是在某种操作顺序下读到过期值，很难复现。但如果写全之后性能明显变差，正确的处理顺序是：

1. 先检查这个 effect 是否真的需要响应那个值，能不能把值提到 effect 外面计算；
2. 再看 effect 是否承担了太多职责，拆成两个独立 effect；
3. 确认之后仍需要「只订阅一次」，才用 ref 存最新值，并在注释里写清原因。

## 参考资料

- React 官方文档：使用 Effect 同步——响应式值与依赖
- React 官方文档：你可能不需要 Effect（含「用 ref 读取最新值」的讨论）
- Dan Abramov：A Complete Guide to `useEffect`
- React 官方文档：严格模式（StrictMode 的重复挂载检查）
