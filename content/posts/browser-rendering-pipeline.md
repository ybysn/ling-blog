---
title: 浏览器渲染流程：从 HTML 到像素
slug: browser-rendering-pipeline
date: 2026-12-22
description: 拆解浏览器把 HTML 变成屏幕像素的完整链路：解析、样式计算、布局、绘制、合成，以及每个阶段能做什么性能优化。
category: 前端开发
tags: [浏览器, 渲染, 性能优化]
---

一块 60Hz 的屏幕每秒要刷新六十次，每一轮只有十六毫秒多一点，浏览器却得在这段时间里处理输入、算样式、排版、绘制再合成，真正留给业务脚本的余量少得可怜。把 HTML 变成像素的那条流水线因此不是科普插图，而是性能预算的来源。这篇拆开解析、样式计算、布局、绘制、合成五个阶段，说明渲染树为什么不等于 DOM 树、transform 动画为什么便宜，以及阻塞渲染的关键路径该从哪里切。

## 一条流水线，五个阶段

浏览器拿到一个 HTML 文件，到屏幕上出现像素，中间大致经过五个阶段：

| 阶段 | 做什么 | 产物 | 主要耗时因素 |
|---|---|---|---|
| 解析 | HTML → DOM，CSS → CSSOM | DOM 树、CSSOM 树 | 文档大小、嵌套深度、阻塞资源 |
| 样式计算 | 为每个节点算出最终样式 | 渲染树（Render Tree） | 选择器复杂度、样式表数量 |
| 布局 Layout | 计算每个盒子的位置和尺寸 | 几何信息 | 元素数量、重排范围 |
| 绘制 Paint | 生成绘制指令、填充像素 | 绘制记录、图层位图 | 阴影、圆角、渐变、大面积重绘 |
| 合成 Composite | 按层级合成最终画面 | 屏幕像素 | 图层数量、GPU 纹理上传 |

需要说明的是，**渲染树不等于 DOM 树**：`display: none` 的节点不进入渲染树，`<head>` 里的内容也不进入；而 `::before` 这类伪元素会进入。

## 解析：DOM 和 CSSOM 是怎么长出来的

HTML 解析是**边下载边解析**的，遇到 `<script>` 会出问题：

```html
<!-- 会阻塞解析：必须等脚本下载并执行完，后面的 HTML 才继续解析 -->
<script src="app.js"></script>

<!-- defer：不阻塞解析，等文档解析完、按顺序执行 -->
<script defer src="app.js"></script>

<!-- async：不阻塞解析，下载完立刻执行，顺序不保证 -->
<script async src="analytics.js"></script>
```

因为 JS 可能调用 `document.write` 或者查询 DOM，浏览器必须暂停解析等脚本执行完。同理，**CSS 会阻塞渲染**：如果 JS 要读样式，浏览器还得等 CSSOM 构建完成才能执行脚本，所以 CSS 阻塞渲染也间接阻塞脚本。

优化点很直接：

- 关键 CSS 内联到 `<head>`，非关键样式异步加载；
- 首屏不需要的脚本用 `defer` / `async` 或动态 `import()`；
- 用 `<link rel="preload">` 提前拉关键资源。

## 样式计算与重排、重绘

样式计算是**自右向左**匹配选择器的，`.nav ul li a` 会先找所有 `a`，再逐级向上验证。所以选择器越短、越少用后代选择器，匹配越快。

当元素的几何属性变化，浏览器需要重新布局，这就是**重排（reflow）**；只有颜色、背景这类不影响几何的属性变化，只需要**重绘（repaint）**；如果变化能由合成线程处理（如 `transform`、`opacity`），则只需**重新合成**。

代价递增：`重新合成 < 重绘 < 重排`。

一个常见的坑是**布局抖动（layout thrashing）**：

```js
// 差：每轮都读一次布局属性，强制同步布局
for (const el of items) {
  el.style.width = el.offsetWidth + 10 + 'px';
}

// 好：先批量读，再批量写
const widths = items.map((el) => el.offsetWidth);
items.forEach((el, i) => {
  el.style.width = widths[i] + 10 + 'px';
});
```

读取 `offsetWidth`、`getBoundingClientRect()`、`scrollTop` 这类属性会强制浏览器立刻完成布局计算。读写交替就会反复触发。

## 触发重排的常见属性

记住一条判断标准：**是否影响几何布局**。

| 属性类别 | 例子 | 代价 |
|---|---|---|
| 几何 | `width`、`height`、`padding`、`margin`、`border` | 重排 |
| 定位 | `top`、`left`、`position` | 重排 |
| 字体/内容 | `font-size`、`line-height`、文本变更 | 重排 |
| 外观 | `color`、`background-color`、`box-shadow`、`visibility` | 重绘 |
| 合成 | `transform`、`opacity`、`filter` | 仅合成 |

动画想跑满 60fps，优先用 `transform` 和 `opacity`。把动画元素提升为独立图层（`will-change: transform`）可以避免影响其他元素，但**不要滥用**——每个图层都要占显存，图层过多反而更慢。

## 合成与分层

合成器把页面拆成多个图层，每个图层有自己的位图，最后由 GPU 合成。这也是 `transform` 动画能便宜的原因：改的是图层的变换矩阵，不用重绘位图。

```css
.card {
  /* 提示浏览器为这个元素单独建图层 */
  will-change: transform;
  transition: transform 0.2s ease;
}
.card:hover {
  transform: translateY(-4px);
}
```

副作用也要清楚：`will-change` 常驻会长期占显存，正确做法是在 hover 前用 JS 加上、动画结束后移除，或者干脆不写，让浏览器自己判断。

## 阻塞渲染的关键路径

首屏时间（FCP）取决于关键渲染路径的长度：HTML 下载 → DOM → CSSOM → 渲染树 → 布局 → 绘制。任何一步被长任务卡住，首屏就往后推。

几个能直接量的指标：

- **FCP**：首次内容绘制；
- **LCP**：最大内容绘制，衡量主要内容可见时间；
- **CLS**：累积布局偏移，衡量视觉稳定性；
- **INP**：交互到下次绘制，衡量响应性。

CLS 的常见来源是**没有指定宽高的图片和动态插入的内容**：

```html
<!-- 给图片写死宽高比，避免加载后撑开布局 -->
<img src="hero.webp" width="1200" height="630" alt="封面">
```

```css
img { max-width: 100%; height: auto; }
```

配合 `aspect-ratio` 可以更精确地预留空间。

## 一帧的时间预算

屏幕 60Hz 意味着每 16.6ms 必须产出一帧，120Hz 只有 8.3ms。这 16.6ms 里浏览器要同时干完：处理输入事件、执行定时器和微任务、跑 `requestAnimationFrame` 回调、样式计算、布局、绘制、合成。留给业务代码的时间通常不到 10ms。

所以判断一个交互是否流畅，看的不是「代码跑得快不快」，而是「有没有在单帧里做完」。一个 80ms 的同步循环，用户感受到的就是掉 5 帧。这也是为什么长列表渲染、大表格排序、复杂的正则匹配这类操作必须分片或者搬到 Worker 里。

需要区分两类工作：

- **渲染相关工作**（样式、布局、绘制）必须留在主线程，因为它们要访问 DOM；
- **纯计算工作**（数据解析、加解密、图像处理）可以放进 Web Worker，用 `postMessage` 交换数据，主线程只负责把结果画出来。

一个常见的误用是把 JSON 解析和筛选放到 Worker 里，结果每次都要 `structuredClone` 大对象，序列化成本超过了计算本身。Worker 适合「一次传入、长时间计算、一次返回」的场景。

## 从渲染角度看首屏优化

首屏优化的目标很具体：让第一次有意义的绘制尽早发生。可以按流水线的每一环拆：

| 环节 | 优化手段 |
|---|---|
| HTML 下载 | 压缩、HTTP 缓存、CDN、服务端流式渲染（分块传输，边收边解析） |
| CSS | 关键 CSS 内联，非关键样式异步加载，避免 `@import` 串行 |
| JS | `defer`/`async`、代码分割、首屏不需要的逻辑延迟到交互时加载 |
| 图片 | 指定宽高、`loading="lazy"`（首屏图不要懒加载）、`fetchpriority="high"` 标记 LCP 图 |
| 字体 | `font-display: swap`、预加载关键字体、用系统字体兜底 |
| 服务端 | SSR/SSG 直接返回带内容的 HTML，而不是等 JS 渲染 |

几个容易反效果的细节：`preload` 用多了会抢占带宽，把关键资源挤到后面；`loading="lazy"` 加在首屏主图上会让 LCP 变差；`font-display: swap` 会带来文字闪动，如果品牌字体很重要，要考虑回退字体与主字体的度量对齐。

另外，**首屏之外的渲染成本往往更值得关注**。用户滚动到某处才出现的复杂组件，如果在页面加载时就全量渲染，会拖慢主线程的初始空闲时间，影响后续交互。用 `content-visibility: auto` 可以让屏幕外的内容跳过渲染工作，代价是需要配合 `contain-intrinsic-size` 预留尺寸，否则滚动条会跳。

## 用 DevTools 验证

排查渲染问题不要靠猜，用 Performance 面板录制一次交互，看火焰图里是否有长任务（超过 50ms）、强制同步布局（紫色 Layout 块标着 Forced reflow）、以及大量 Layout Shift。

Layers 面板能看图层拆分，Rendering 面板可以打开 Paint flashing 观察重绘区域。

## 参考资料

- MDN：Critical rendering path、Rendering performance
- W3C：CSS Cascading and Inheritance、CSSOM 规范
- 《Web 性能权威指南》（O'Reilly）
- web.dev：Core Web Vitals
