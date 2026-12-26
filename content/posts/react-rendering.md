---
title: React 渲染机制：虚拟 DOM、Fiber 与调和
slug: react-rendering
date: 2026-11-26
description: React 把「描述界面」和「更新界面」拆开：元素对象、Fiber 链表、双缓冲与调和算法各自负责什么，以及 key、批处理、并发渲染的底层原因。
category: 前端开发
tags: [React, 虚拟DOM, 前端框架]
seeAlso: [virtual-dom-and-fiber, hooks-closure-pitfalls, react-state-management, browser-rendering-pipeline]
aliases: [React 渲染, Fiber, 协调]
---

组件函数被调用一次，屏幕上不一定发生任何改动；反过来，一次用户输入可能让几十个组件各算一遍。React 把「描述界面」与「更新界面」拆成两段，中间隔着一棵普通对象树和一条可中断的链表。这篇解释元素对象、Fiber 链表上 child 与 sibling 和 return 三个指针的走法、双缓冲里两棵树如何互换角色，以及 key、批处理、并发渲染这些日常写法的底层原因，也说明 effect 在什么时刻才真正执行、为什么容易踩空。

## 渲染不是操作 DOM

React 的渲染分两步：

- **render 阶段**（可中断）：执行组件函数，算出「这次界面应该长什么样」，得到一棵元素树；
- **commit 阶段**（同步、不可中断）：把差异一次性写进真实 DOM。

所谓「虚拟 DOM」其实就是**普通的 JS 对象**：

```js
// JSX 编译后的产物，就是一个描述对象
const el = {
  type: 'button',
  props: { className: 'btn', children: '提交' },
  key: null,
};
```

它的价值不在「比真实 DOM 快」，而在于：**让描述界面变成纯计算**，于是可以缓存、可以比较、可以在不同宿主（DOM、Native、Canvas）之间复用同一套描述。

## Fiber：把递归变成可中断的链表

React 16 之前的调和是**递归**的，一旦开始就停不下来。要支持「让出主线程、优先处理用户输入」，递归栈就不够用了，于是有了 Fiber。

Fiber 是一个链表节点，用三个指针把树串成可遍历结构：

| 字段 | 含义 |
|---|---|
| `child` | 第一个子节点 |
| `sibling` | 下一个兄弟节点 |
| `return` | 父节点 |
| `stateNode` | 对应的真实节点 / 组件实例 |
| `alternate` | 另一棵树上的对应节点（双缓冲） |

遍历时不需要递归栈：有 `child` 就往下，没有就找 `sibling`，都没有就沿 `return` 回退。这样「工作单元」可以一个个执行，每执行完一个就检查是否需要让出主线程。

## 双缓冲

React 在内存里同时维护两棵 Fiber 树：

- **current**：当前显示在屏幕上的；
- **workInProgress**：正在构建的新树。

两者通过 `alternate` 互相指向。构建完成后 commit 阶段只需切换指针，然后把 workInProgress 标记为新的 current。这种「先算完、再一次性替换」的模式就是双缓冲，好处是渲染中断也不会让用户看到半成品界面。

## 调和：diff 的三个假设

完整比较两棵树是 O(n³)，React 用三个假设把它降到 O(n)：

1. **类型不同就整个丢弃**：`<div>` 变成 `<span>`，直接卸载子树重建，不尝试复用；
2. **同层比较**：只比较同一层级的兄弟节点，不做跨层移动检测；
3. **用 key 标识元素身份**：同一层里靠 key 匹配「这是不是同一个东西」。

```jsx
// ❌ 用数组下标做 key：插入元素后，后面的 key 全部错位
{items.map((item, i) => <Row key={i} {...item} />)}

// ✅ 用稳定 id：React 能准确知道谁新增、谁移动、谁删除
{items.map((item) => <Row key={item.id} {...item} />)}
```

下标 key 的典型症状是：列表头插一条，后面每一行的状态（输入框内容、展开状态）都跟着往下错一位，因为 React 认为「key 没变，只是 props 变了」，于是复用组件实例并只更新 props。

## 批处理与 render 次数

React 18 起，**自动批处理**覆盖所有场景：事件处理、Promise、`setTimeout` 里的多次 `setState` 都会合并成一次渲染。

```js
function onClick() {
  setCount((c) => c + 1);
  setFlag(true);
  // 只触发一次重新渲染
}

setTimeout(() => {
  setCount((c) => c + 1);
  setFlag(true);
  // React 18 起同样只渲染一次；React 17 会渲染两次
}, 0);
```

但批处理只在「同一次执行上下文」里生效，`await` 会切断它：

```js
async function submit() {
  setLoading(true);
  await api.save();     // 这里的 await 让前面的 setState 单独提交了一次
  setLoading(false);    // 又一次渲染
}
```

需要强制同步渲染时可以用 `flushSync`，但要清楚它会打断批处理，通常只在需要立刻读 DOM 时使用。

## 跳过不必要的渲染

默认情况下，父组件重新渲染会带动所有子组件。React 提供三个层次的拦截：

| 手段 | 适用场景 |
|---|---|
| `React.memo` | 纯展示组件，props 不变时跳过 |
| `useMemo` | 缓存计算结果，避免每次重新算 |
| `useCallback` | 缓存函数引用，配合 `memo` 使用 |
| 状态下沉 / 拆分组件 | 让状态只在最小范围生效 |

需要强调的是：**`memo` 是浅比较**，父组件每次传入新的对象字面量或箭头函数，比较就会失败。

```jsx
// ❌ 每次渲染都是新对象 / 新函数，memo 形同虚设
<Chart options={{ smooth: true }} onReady={() => ready()} />

// ✅ 引用稳定
const options = useMemo(() => ({ smooth: true }), []);
const onReady = useCallback(() => ready(), []);
<Chart options={options} onReady={onReady} />
```

优化之前先测量：多数项目的瓶颈不在多余的渲染，而在过大的单次渲染或错误的数据流。可以用 Profiler 面板录一段交互，看每个组件的 render 耗时。

## 并发渲染

开启并发能力后（`createRoot` + `startTransition` / `useDeferredValue`），render 阶段会被切成时间片，浏览器可以在片与片之间处理输入和渲染，所以长列表更新不再卡住输入框：

```jsx
const [query, setQuery] = useState('');
const deferredQuery = useDeferredValue(query);
// 输入框用 query，渲染结果用 deferredQuery，输入始终优先
```

注意 `useDeferredValue` 只是把值「延后」，不负责请求去重，也不保证一定延后，它是优先级工具而不是节流工具。

## 一个组件重渲染时到底发生了什么

调用 `setState` 后，React 不会立刻渲染。它先标记更新、把更新放进调度队列，然后按优先级安排一次工作循环。真正开始工作时：

1. 从根节点出发，把需要更新的 Fiber 标记出来（从触发更新的组件一路上溯到 root，标记 `lane`）；
2. 逐个执行组件函数（或类组件的 render），拿到新的元素；
3. 用 `reconcileChildFibers` 把新元素和旧 Fiber 对比，能复用的打上「更新」标记，不能复用的打上「删除」和「新增」；
4. render 阶段结束，进入 commit：先执行 `getSnapshotBeforeUpdate` / `useLayoutEffect` 的清理，再改 DOM，再执行 `useLayoutEffect`，最后异步执行 `useEffect`。

有一个常被忽略的点：**父组件重渲染时，子组件函数默认会被再次调用**，即使 props 完全没变。因为 React 不知道子组件的输出是否变化，它只能先算一遍，再靠 diff 判断 DOM 要不要改。所以「重渲染」和「DOM 真的变了」是两件事，前者是计算成本，后者是布局与绘制成本。

`React.memo` 的作用是在第 2 步之前短路：props 浅比较相等，直接复用上一次的元素，跳过函数调用和子树遍历。这就是为什么它只对「props 稳定」的组件有效。

## useEffect 的时机与常见问题

`useEffect` 在 commit 之后**异步**执行，所以它不会阻塞绘制；`useLayoutEffect` 在 DOM 改完后**同步**执行，会阻塞绘制，适合读取布局并同步修正（比如测量元素尺寸后调整 tooltip 位置）。

```jsx
function Tooltip({ anchor }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    const rect = anchor.current.getBoundingClientRect();
    setPos({ top: rect.bottom, left: rect.left });   // 绘制前修正，避免闪一下
  }, [anchor]);

  return <div ref={ref} style={{ position: 'fixed', ...pos }} />;
}
```

依赖数组的规则要记牢：

| 写法 | 含义 |
|---|---|
| 不写第二个参数 | 每次渲染后都执行 |
| `[]` | 只在挂载后执行一次，清理在卸载时执行 |
| `[a, b]` | `a` 或 `b` 变化时执行 |
| 依赖里放了每次新建的对象/函数 | 等价于每次渲染都执行 |

开发环境下用 `StrictMode` 时，effect 会「挂载 → 清理 → 再挂载」执行两次，用来暴露没有正确清理的副作用。这不是 bug，但意味着 effect 里发请求、加监听都必须有对应的清理逻辑，否则会出现重复请求或重复绑定。

## 状态设计与渲染成本

很多时候渲染慢的根因不在渲染，而在状态放错了位置：

- **状态放在太高层的组件**：一处输入让整棵树重渲染。把状态下沉到真正使用它的最小子树。
- **把派生数据放进 state**：`useState` 存一份可以从 props 算出来的值，同步逻辑容易出错，还会多一次渲染。直接用计算或者 `useMemo`。
- **列表状态用下标做键**：既影响性能也影响正确性。
- **大量小状态合成一个对象**：一次 `setState` 会整体替换对象，任何字段变化都触发重渲染；反过来，需要原子更新的相关字段应放在同一个对象里。

对于超长列表，真正的解法是**虚拟滚动**：只渲染视口内的几十行。这不是 React 特有的优化，而是浏览器节点数量本身的成本问题——几千个 DOM 节点即使不做任何 diff，样式计算和布局也要花时间。

## 常见误解

- **「虚拟 DOM 比直接操作 DOM 快」**：不对。单次精准的 DOM 操作一定更快；虚拟 DOM 的收益是让「声明式写法」在小成本内可行。
- **「key 只影响性能」**：也影响正确性，见上面的下标 key。
- **「setState 之后 DOM 立刻更新」**：不一定，要在 `useEffect` / `useLayoutEffect` 或 `flushSync` 之后。
- **「Fiber 让渲染不再阻塞」**：commit 阶段仍是同步的，大量 DOM 变更照样会卡。

## 参考资料

- React 官方文档：React 内幕（Render 阶段、Commit 阶段）、reconciliation
- React 源码：`packages/react-reconciler`、`ReactFiberWorkLoop`
- Andrew Clark：React Fiber Architecture
- React 官方博客：React 18 中的并发渲染
