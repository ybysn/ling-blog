---
title: 虚拟 DOM 与 React Fiber 架构
slug: virtual-dom-and-fiber
date: 2026-10-27
description: 从元素对象到 Fiber 链表，讲清虚拟 DOM 的数据结构、diff 的复杂度假设，以及 Fiber 如何把递归调和拆成可中断的工作单元与优先级调度。
category: 前端开发
tags: [React, 虚拟DOM, Fiber]
---

同一块界面被多个状态交叉决定时，手写的节点操作很快会互相覆盖，谁也说不清哪里被改过。虚拟 DOM 把「界面长什么样」变成纯函数的返回值，diff 再算出最小变更集合；Fiber 则把递归调和拆成可中断的工作单元，让渲染能按优先级让路。这篇讲清两者各自解决了什么，又付出了什么代价。

## 从手写节点操作到描述对象

直接写 DOM 的时代，界面状态散落在各个节点上：改一个计数要找到对应的 `span`，切换展开状态要手动加类名。功能少时看不出问题，一旦同一块界面由多个状态交叉决定，手写的节点操作就会互相覆盖，最终变成谁也说不清哪里改了哪里。

虚拟 DOM 的思路是把「界面应该长什么样」写成纯函数的返回值：

```js
// 描述层：输入状态，输出描述对象，不碰任何真实节点
function view(state) {
  return {
    type: 'ul',
    props: { class: 'list' },
    children: state.items.map((item) => ({
      type: 'li',
      props: { key: item.id },
      children: item.text,
    })),
  };
}
```

这棵对象树就是虚拟 DOM。它只是数据，不持有 DOM 引用。渲染器拿到新旧两棵树之后，比较出最小变更集合，再一次性应用到真实节点上。JSX 编译后产出的正是这种结构，只是写法更像 HTML。

## 虚拟 DOM 的收益与代价

把它当成「性能优化手段」是最常见的误解。真正的收益在别处：

| 维度 | 直接操作 DOM | 虚拟 DOM |
|---|---|---|
| 单次更新成本 | 最低，只改需要改的节点 | 先 diff 再改，多一层计算 |
| 状态与界面一致性 | 靠人维护，容易漏改 | 由「界面 = f(状态)」保证 |
| 跨平台复用 | 绑定 DOM API | 同一份描述可给 DOM、Native、Canvas |
| 调试方式 | 直接看节点 | 需要工具查看树与差异 |
| 适用场景 | 少量交互、精细动画 | 中大型界面、状态来源多 |

> 虚拟 DOM 不是「比真实 DOM 快」的技术。它用一次可接受的比较成本，换来「界面是状态的函数」这个可推理的心智模型；性能是附带结果，不是出发点。

代价也要说清楚：diff 本身要遍历两棵树，组件函数每次都要重新执行，如果一次更新牵动上千个组件，这份计算成本是实打实的。所以真正需要优化的场景，往往不是「要不要用虚拟 DOM」，而是「怎么减少不必要的遍历」。

## diff 的三个假设

比较两棵任意树的最优算法是 O(n³)，工程上不可接受。React 用三个假设把它降到 O(n)：

1. **类型不同就整体重建**：`div` 变成 `span`，直接卸载子树，不尝试复用内部节点。
2. **只比较同层**：不做跨层移动检测，把节点从 A 列表挪到 B 列表，会被当成删除加新增。
3. **key 标识身份**：同层兄弟之间靠 key 判断「这是不是同一个东西」。

```js
// 用下标做 key：头部插入一条后，后续所有 key 都错位，组件实例被错误复用
items.map((item, index) => h('li', { key: index }, item.text));

// 用稳定 id：新增、移动、删除都能被准确识别
items.map((item) => h('li', { key: item.id }, item.text));
```

第二条假设的副作用常被忽略：把一个元素从容器 A 移到容器 B，React 会删掉再重建，内部状态（输入框内容、滚动位置）全部丢失。需要保留状态时，应该让它「留在同一层同一 key」，而不是靠 DOM 移动。

## Fiber：把递归栈搬到堆上

React 15 的调和是递归函数：遍历一旦开始，调用栈长在引擎的原生栈上，中途没有暂停的接口。要让出主线程、要先处理用户输入，递归写法做不到。

Fiber 的做法是把每个组件或节点变成一个普通对象，用三个指针把树串成可手动遍历的链表：

| 字段 | 作用 |
|---|---|
| `child` | 第一个子 Fiber |
| `sibling` | 下一个兄弟 Fiber |
| `return` | 父 Fiber，用于回溯 |
| `stateNode` | 真实 DOM 节点或类组件实例 |
| `alternate` | 双缓冲中的另一棵树上的对应节点 |
| `flags` | 副作用标记，如插入、更新、删除 |
| `lanes` | 本次更新归属的优先级集合 |

遍历规则很简单：有 `child` 就往下走，没有就找 `sibling`，都没有就沿 `return` 上溯，直到回到根。整个遍历是一个 while 循环，状态存在对象里，随时可以停下来记住「下一个该处理谁」。

> Fiber 的核心不是「更快」，而是「可中断」。它把不可控的调用栈拆成可控的循环，于是才谈得上优先级调度和并发渲染。

## 工作单元与时间切片

循环里每处理一个 Fiber 就是一个工作单元，处理完检查一次剩余时间。时间片用完就把控制权交回浏览器，让浏览器去处理输入、布局和绘制：

```js
// 简化版工作循环：时间片驱动，每个 Fiber 是一个可中断的工作单元
let nextUnitOfWork = rootFiber;

function workLoop(deadline) {
  while (nextUnitOfWork && deadline.timeRemaining() > 1) {
    nextUnitOfWork = performUnitOfWork(nextUnitOfWork);
  }
  if (nextUnitOfWork) {
    schedule(); // 时间片用完但还有活：让出主线程，下一轮继续
  } else {
    commitRoot(); // 全部算完，一次性写入 DOM
  }
}

function schedule() {
  // React 内部用的是 MessageChannel，比 setTimeout 少一次 4ms 的最小延迟
  const channel = new MessageChannel();
  channel.port1.onmessage = () => workLoop({ timeRemaining: () => 5 });
  channel.port2.postMessage(null);
}
```

`performUnitOfWork` 做的事是：执行组件函数（或类组件的 render），得到新元素，与旧 Fiber 对比，返回下一个工作单元。返回值可能是子节点，也可能是回溯找到的兄弟节点，也可能是 `null`（整棵树算完了）。

优先级用 `lanes` 表示，是一组位掩码。点击输入这类交互落在高优先级车道，`startTransition` 包裹的更新落在低优先级车道。低优先级的工作可以被高优先级打断，被打断的活下次重新做——所以 render 阶段必须是纯的。

## 双缓冲与提交阶段

内存里同时存在两棵 Fiber 树：`current` 是当前显示在屏幕上的，`workInProgress` 是正在构建的。两者通过 `alternate` 互相指向，节点复用，只创建新节点。

构建完成后进入 commit 阶段，这一步是**同步且不可中断**的，顺序固定：

1. `useLayoutEffect` 的清理函数（上一次的），同步执行；
2. 执行 DOM 变更（插入、更新、删除）；
3. `useLayoutEffect` 的回调，同步执行，可读布局；
4. 把 `current` 指针切到 `workInProgress`；
5. 异步执行 `useEffect`。

双缓冲的意义是：render 阶段被反复打断甚至丢弃时，用户看到的永远是上一次完整的界面，不会出现半成品。

## 常见坑与取舍

- **在 render 阶段做副作用**。render 可能被重复执行、被中断、被丢弃，写 DOM、发请求、改全局变量都会出问题。副作用应放进 effect 或事件处理。
- **以为 `startTransition` 能省掉渲染**。它只是降低优先级、允许打断，计算量没变。
- **以为 commit 不会卡**。commit 是同步的，一次插入几千个节点照样掉帧，长列表要靠虚拟滚动。
- **把 ref 当成同步的 DOM 出口**。ref 在 commit 阶段才赋值，render 期间读到的还是旧值。
- **滥用 `memo`**。浅比较挡不住每次新建的对象字面量和箭头函数，父组件传参不稳定时 `memo` 形同虚设。

> 优化的顺序应该是：先减少需要计算的范围（拆分组件、下沉状态），再减少计算的次数（缓存引用），最后才是考虑并发与调度。反过来的顺序通常只是在给已经很重的渲染加一层遮羞布。

## 参考资料

- React 官方文档：React 内幕——Render 阶段、Commit 阶段与树遍历顺序
- React 官方文档：使用 key 保持列表顺序
- React 源码：`packages/react-reconciler/src/ReactFiberWorkLoop.js`
- Andrew Clark：React Fiber Architecture（Fiber 设计文档）
