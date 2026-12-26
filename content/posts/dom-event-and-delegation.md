---
title: DOM 事件流与事件委托
slug: dom-event-and-delegation
date: 2026-10-19
description: 从捕获、目标、冒泡三个阶段讲清事件流，说明事件委托的实现与边界，以及 passive 监听、stopPropagation、事件委托失效等高频问题。
category: 前端开发
tags: [DOM, 事件, 浏览器]
---

几百行待办列表，是给每一行绑一个监听器，还是只在容器上挂一个？这个选择背后是 DOM 事件的完整传播路径：捕获、目标、冒泡三个阶段，决定了监听器何时被调用、又会被谁拦住。这篇讲清事件流的规则，再讲事件委托的写法与代价，包括 closest 为何不可省、focus 与 blur 这类不冒泡的事件为何让委托失效、stopPropagation 如何打断它，以及 passive 监听对滚动性能的影响。

## 事件流的三个阶段

DOM 事件不是「在目标元素上触发」这么简单。规范定义的传播路径分三段：

1. **捕获阶段**：从 `window` 沿祖先链向下，直到目标元素的父节点；
2. **目标阶段**：事件到达目标元素本身，此时捕获与冒泡监听都可能触发；
3. **冒泡阶段**：从目标元素的父节点向上，回到 `window`。

`addEventListener(type, fn, useCapture)` 的第三个参数（或 `{ capture: true }`）决定监听器挂在哪个阶段。默认是冒泡。

```js
const box = document.querySelector('.box');

box.addEventListener('click', () => console.log('捕获'), true);
box.addEventListener('click', () => console.log('冒泡'), false);

// 点击 .box 内部的按钮时输出：捕获 → 冒泡
```

这个顺序决定了很多现象。比如点击按钮时，父元素也会收到 `click` 事件，因为它处在冒泡路径上。

> 事件流的方向决定了「谁先知道」。捕获适合做拦截与预处理（比如全局记录、拦截某些区域），冒泡适合做统一处理（事件委托）。

## 事件委托的实现

如果列表有几百行，每行绑一个监听器，内存与绑定成本都不划算，而且新增行还要补绑。事件委托利用冒泡，把监听器挂在容器上，用 `event.target` 判断真正被点的是哪个元素：

```js
const list = document.querySelector('#todo-list');

list.addEventListener('click', (event) => {
  // closest 会沿祖先链向上找，命中最近的那个 li
  const item = event.target.closest('li[data-id]');
  if (!item || !list.contains(item)) return; // 点在空白处或列表外

  if (event.target.matches('.delete')) {
    removeTodo(item.dataset.id);
  } else {
    toggleTodo(item.dataset.id);
  }
});
```

用 `closest` 而不是直接读 `event.target`，是因为点击的可能是内部的图标或文字节点，`target` 是那个最深的元素。判断 `list.contains(item)` 是防御性检查，避免嵌套结构里取到容器外的元素。

| 对比 | 逐个绑定 | 事件委托 |
|---|---|---|
| 监听器数量 | 与节点数成正比 | 固定一个 |
| 动态节点 | 需要补绑 | 自动生效 |
| 内存占用 | 高 | 低 |
| 定位精度 | 直接拿到元素 | 需要 `closest` 判断 |
| 不冒泡的事件 | 可以正常绑定 | 失效（如 `focus`、`blur`、`mouseenter`） |

## 委托失效的场景

不是所有事件都冒泡。`focus`、`blur`、`mouseenter`、`mouseleave`、`load`、`scroll`（元素滚动）都不冒泡，用委托会收不到。替代方案是用冒泡版本的事件：

- `focus` → `focusin`，`blur` → `focusout`；
- `mouseenter` → `mouseover`，`mouseleave` → `mouseout`（这两个会冒泡，但会在子元素间重复触发，需要额外判断）。

另一个失效场景是元素阻止了冒泡：

```js
// 子组件调用了 stopPropagation，委托在容器上的监听器收不到
button.addEventListener('click', (e) => {
  e.stopPropagation();
  doSomething();
});
```

第三方组件库经常这么干，导致页面级的委托逻辑「莫名失效」。解法是在捕获阶段挂监听（捕获阶段在目标阶段之前执行，`stopPropagation` 拦不住父级捕获），或者改用组件库暴露的回调。

## passive 与滚动性能

`touchstart`、`touchmove`、`wheel` 这类事件，如果监听器里调用了 `preventDefault()`，浏览器必须等 JS 执行完才能决定是否滚动，滚动就会卡顿。`passive: true` 提前声明「我不会阻止默认行为」，浏览器就能立刻滚动：

```js
// 滚动性能优化：明确声明不阻止默认行为
window.addEventListener('wheel', onWheel, { passive: true });

// React 17+ 的根容器上，touchstart/touchmove/wheel 默认就是 passive
// 需要 preventDefault 时只能通过 ref 直接给元素绑定
elementRef.current.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoom(e.deltaY);
}, { passive: false });
```

## 停止传播与阻止默认

两个方法名字相近，语义完全不同：

| 方法 | 作用 | 不影响 |
|---|---|---|
| `stopPropagation()` | 阻止事件继续传播到后续节点 | 同一节点上的其他监听器仍会执行 |
| `stopImmediatePropagation()` | 阻止传播，并阻止同节点后续监听器 | 无 |
| `preventDefault()` | 阻止浏览器默认行为（跳转、提交、勾选） | 事件仍会传播 |

`preventDefault()` 对自定义事件无效，对 `passive` 监听器无效（会在控制台告警）。表单提交拦截要用它，且要注意 `submit` 事件在表单元素上，`click` 在按钮上——只拦 `click` 拦不住回车提交。

## 事件委托的取舍

委托不是「更好」，而是一种权衡：

- 列表类、动态内容、大量同类节点：委托收益明显；
- 少量静态节点：直接绑定更清晰，也更好调试；
- 需要精细控制顺序或依赖捕获阶段的逻辑：不要委托；
- 组件库内部的交互：让库自己管，避免在容器上猜测内部结构。

> 事件委托的前提是「DOM 结构稳定且可预测」。当内部结构由第三方渲染、类名可能变化时，用 `closest` 猜结构的代码会随对方一次升级就失效。

## 自定义事件与跨组件通信

原生事件流之外，还可以用 `CustomEvent` 在元素上派发自定义事件，作为跨组件通信的轻量方案：

```js
// 派发：需要传递数据时放在 detail 里，bubbles 决定是否冒泡
el.dispatchEvent(new CustomEvent('cart:add', {
  bubbles: true,
  detail: { sku: 'A-100', qty: 1 },
}));

// 监听：在容器上统一接收，detail 的类型靠约定或 d.ts 声明
document.addEventListener('cart:add', (event) => {
  addToCart(event.detail.sku, event.detail.qty);
});
```

用自定义事件替代「回调一层层往下传」在表单、拖拽、弹窗这类跨组件场景里很顺手。代价是类型不安全：`detail` 的结构全靠约定，需要在全局声明里补上事件类型映射才能拿到类型提示；而且事件一旦派发，谁在监听、监听顺序如何，都很难从代码结构上看出来。规模大时还是应该用状态管理方案。

## 事件与渲染性能

高频事件（`scroll`、`resize`、`mousemove`、`input`）的处理函数如果直接读布局或改样式，很容易造成掉帧。两条经验：

- **读写分离**：先批量读取（`offsetTop`、`getBoundingClientRect`），再批量写入（改 `style`），避免强制同步布局；
- **降频**：`scroll` 用 `requestAnimationFrame` 节流，`input` 用防抖，`resize` 用 `ResizeObserver` 替代。

`IntersectionObserver` 和 `ResizeObserver` 是更好的替代品：它们由浏览器在渲染帧里调度，不需要在主线程上反复计算，比手写 `scroll` 监听可靠得多。滚动到底部加载更多、图片懒加载、元素尺寸监听，都应该优先用这两个 API。

## 从事件到状态

事件处理里最常见的结构性问题是「事件驱动地改一堆状态」。点击一个按钮，同时改 loading、改列表、改选中项、发请求，逻辑散落在各个监听器里，重复触发时顺序不可控。更稳的写法是把监听器当成「意图」的入口：监听器只负责识别意图和取出参数，真正的状态变更交给统一的状态层处理。

这样做的好处是事件与状态解耦：同一个意图可以由点击触发，也可以由快捷键、手势、程序调用触发，而处理逻辑只有一份。事件委托在这里仍然有用——它解决的是「在哪里监听」，状态层解决的是「监听到之后做什么」，两个问题分开处理，代码才不会被监听器的嵌套结构绑架。

## 常见坑

- **在 `window` 上委托却忘了判断来源**：页面上任何点击都会触发，包括点击弹层、iframe 外部区域。要判断 `event.target` 是否在容器内。
- **委托和 `stopPropagation` 冲突**：组件里阻止冒泡，外层委托就失效。要么统一约定不阻止冒泡，要么用捕获阶段。
- **`event.target` 是文本节点**：老浏览器里可能拿到文本节点，用 `event.target.nodeType === 1 ? event.target : event.target.parentElement` 兜底，现代浏览器基本不会。
- **忘记移除监听**：`removeEventListener` 必须传同一个函数引用，匿名函数无法移除。用 `AbortController` 的 `signal` 可以一次性移除一组监听。
- **在 `scroll` 里直接读布局**：触发强制同步布局（layout thrashing），读写分离或改用 `IntersectionObserver`。

```js
// 用 AbortController 批量移除监听器，避免引用对不上
const controller = new AbortController();
list.addEventListener('click', onClick, { signal: controller.signal });
window.addEventListener('resize', onResize, { signal: controller.signal });

// 组件卸载时一次性清理
controller.abort();
```

## 参考资料

- MDN：事件简介（事件流、捕获与冒泡）、`EventTarget.addEventListener`
- MDN：`Event.stopPropagation`、`preventDefault`、`passive` 选项说明
- DOM Standard：Event dispatch 与事件路径的规范定义
- web.dev：Improve scrolling performance with passive listeners
