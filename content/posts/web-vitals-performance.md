---
title: Core Web Vitals 与性能优化
slug: web-vitals-performance
date: 2026-10-22
description: 拆解 LCP、INP、CLS 三个核心指标的测量口径与优化手段，讲清实验室数据与真实用户数据的差别，以及性能优化的优先级判断。
category: 前端开发
tags: [性能优化, Web Vitals, 前端]
---

页面快不快，靠感觉争论很难有结论，把体验拆成几个可测的数字之后才有公共语言。LCP 管加载、INP 管交互响应、CLS 管布局稳定，评估口径取真实访问分布的高分位而非平均值。这篇逐个讲清三项指标的测量方式与优化手段，也讲实验室数据为什么替代不了线上真实数据，以及待办很多时先动哪一个。

## 三个核心指标

Core Web Vitals 是 Google 定义的一组用户体验指标，衡量加载、交互、视觉稳定三个维度：

| 指标 | 含义 | 良好 | 需改进 | 差 |
|---|---|---|---|---|
| LCP | 最大内容绘制，感知加载速度 | ≤ 2.5s | 2.5–4.0s | > 4.0s |
| INP | 交互到下次绘制，响应速度 | ≤ 200ms | 200–500ms | > 500ms |
| CLS | 累积布局偏移，视觉稳定性 | ≤ 0.1 | 0.1–0.25 | > 0.25 |

三个指标都按**真实用户访问的第 75 百分位**评估，不是平均值。这意味着一半以上的访问都必须达标，长尾用户的体验被算进来了。

> 性能指标的意义在于把「快不快」变成一个可讨论的数字。没有度量的时候，优化讨论会退化成「我这儿打开挺快的」。

## LCP：加载阶段优化什么

LCP 元素通常是首屏最大的图片、标题文字或视频封面。它的时间线可以拆成四段：TTFB（服务器响应）、资源加载延迟、资源加载时长、元素渲染延迟。哪一段最长就优化哪一段。

```js
// 用 PerformanceObserver 观察 LCP，定位具体是哪个元素
new PerformanceObserver((list) => {
  const entries = list.getEntries();
  const last = entries[entries.length - 1];
  console.log('LCP', Math.round(last.startTime), last.element, last.url);
}).observe({ type: 'largest-contentful-paint', buffered: true });
```

常见手段：

- **预加载关键资源**：`<link rel="preload" as="image" href="hero.webp" fetchpriority="high">`，让浏览器尽早开始下载。
- **图片尺寸与格式**：用 `srcset` + `sizes` 让浏览器选合适尺寸，用 AVIF / WebP 替代 JPEG / PNG。
- **不要懒加载 LCP 图片**：`loading="lazy"` 会把首屏大图推迟到布局完成后，直接恶化 LCP。
- **内联关键 CSS**，减少首次渲染的阻塞；其余 CSS 异步加载。
- **TTFB 太长**先查服务端与 CDN，前端优化救不回来。

## INP：交互响应优化什么

INP 衡量的是「用户操作到界面给出视觉反馈」的时间。它取代了旧的 FID，因为 FID 只测第一次交互的输入延迟，不测后续处理与绘制。

一次交互的耗时由三部分组成：输入延迟（主线程在忙）、处理时间（事件回调与渲染）、呈现延迟（下一帧绘制）。三者中最大的那块就是优化目标。

```js
// 观察长任务：超过 50ms 的主线程占用都会阻塞交互
new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    console.warn('long task', Math.round(entry.duration), entry.startTime);
  }
}).observe({ type: 'longtask', buffered: true });
```

优化手段：

- **拆分长任务**：把大循环切成小片，用 `setTimeout`、`scheduler.yield()` 或 `requestIdleCallback` 让出主线程。
- **减少渲染工作量**：长列表虚拟滚动、避免一次更新大量节点。
- **降低首屏 JS 体积**：解析与编译 JS 本身占用主线程，代码分割和删除无用依赖收益明显。
- **避免在事件回调里做重计算**：输入框的 `onInput` 里直接跑过滤全量列表，就会明显卡输入。
- **谨慎使用 `useDeferredValue` / `startTransition`**：它们降低优先级，但不减少计算量。

## CLS：布局稳定性优化什么

CLS 统计的是元素意外移动的距离。常见成因：图片没有宽高属性、字体加载后换行、动态插入的广告或提示条把内容顶下去。

```css
/* 给媒体元素预留位置，避免加载后撑开布局 */
img, video {
  max-width: 100%;
  height: auto;
  aspect-ratio: 16 / 9; /* 或用 width/height 属性，浏览器会自动算比例 */
}

/* 字体度量对齐：减少换字体时的行高跳动 */
@font-face {
  font-family: 'Inter';
  src: url('/fonts/inter.woff2') format('woff2');
  font-display: swap;
  size-adjust: 100%;
  ascent-override: 90%;
  descent-override: 22%;
}
```

其他手段：给动态内容预留固定高度、用 `transform` 做动画而不是改 `top` / `height`、把影响布局的提示条提前预留空间。

## 实验室数据与真实数据

Lighthouse 给出的是实验室数据：在受控设备、受控网络下跑一遍，结果可复现但不代表真实用户。CrUX 和 RUM 给出的是真实用户数据，噪声大但反映真实分布。

两者的用法不同：**实验室数据用于定位与验证**（改了有没有用、哪个元素慢），**真实数据用于决策**（是否达标、该先优化哪个页面）。

| 维度 | 实验室（Lighthouse） | 真实用户（RUM） |
|---|---|---|
| 数据来源 | 单次模拟运行 | 大量真实访问 |
| 复现性 | 高 | 低 |
| 覆盖 | 一个页面、一种网络 | 全量页面、真实设备分布 |
| 适合回答 | 「怎么改」「改完快了没」 | 「有没有达标」「用户在哪里卡」 |

> 只在 Lighthouse 上刷分是典型的自欺欺人：把图片压到失真、把 JS 挪到 `onload` 之后，实验室分数很好看，真实用户依然在等。

## 上报与采样

真实数据需要自己采集。`web-vitals` 库把指标封装成回调，上报时要注意几点：

- 用 `navigator.sendBeacon` 或 `fetch(..., { keepalive: true })`，页面关闭时也能送出；
- **采样**，全量上报会带来可观的服务端成本；
- 带上设备类型、网络类型、页面路径，否则数据无法指导优化；
- 上报本身不能阻塞页面，也不该影响被测量的指标。

```js
import { onLCP, onINP, onCLS } from 'web-vitals';

function report(metric) {
  const body = JSON.stringify({
    name: metric.name,
    value: metric.value,
    rating: metric.rating,
    page: location.pathname,
    id: metric.id, // 用于去重，同一指标只上报一次
  });
  // sendBeacon 不阻塞卸载，适合页面上报
  navigator.sendBeacon('/rum', body);
}

onLCP(report);
onINP(report);
onCLS(report);
```

## 优化的优先级

性能优化最忌「凭直觉改」。可复现的流程是：

1. 拿真实数据找出最差的页面与最差的指标；
2. 用实验室工具（Lighthouse、Performance 面板）复现并定位瓶颈；
3. 按「影响最大、改动最小」的顺序修；
4. 上线后看真实数据是否改善，没有改善说明定位错了。

多数项目的瓶颈集中在三处：首屏加载的关键资源、首屏 JS 体积、主线程长任务。这三个方向的投入回报通常最高。

## 渲染阶段的成本

除三大指标外，还有两个常被提起的辅助信号：`FCP`（首次内容绘制）和 `TBT`（总阻塞时间）。FCP 反映用户多久看到第一点内容，比 LCP 早，适合判断「白屏多久」；TBT 是实验室指标，统计主线程被长任务阻塞的累计时长，和 INP 相关但不等于 INP——TBT 在页面加载期测量，INP 覆盖整个生命周期。

把这些指标和渲染流程对应起来更清楚：HTML 解析与 CSS 加载阻塞首次绘制（影响 FCP），JS 执行阻塞主线程（影响 INP 与 LCP），布局与绘制成本影响帧率（间接影响 INP 的呈现延迟）。所以优化手段可以按阶段归类：网络层做预连接、预加载、压缩；解析层做代码分割、延迟加载非关键 JS；执行层做长任务拆分；渲染层做节点数量控制与合成动画。

## 常见坑

- **预加载过多**：`preload` 太多会抢带宽，反而拖慢真正关键的资源。
- **用平均值看指标**：平均值会被大量快访问拉平，掩盖长尾的差体验。
- **忽略第三方脚本**：统计、客服、广告脚本经常是 INP 与 LCP 的主要拖累，且不受你控制。
- **把 `content-visibility: auto` 用在首屏**：离屏渲染优化用在首屏会导致布局抖动与 LCP 变差。
- **只优化桌面端**：移动端 CPU 与网络差得多，指标通常更差。

## 参考资料

- web.dev：Core Web Vitals（LCP、INP、CLS 的定义与阈值）
- web.dev：Optimize LCP、Optimize INP、Optimize CLS
- GoogleChrome/web-vitals 库文档（指标采集与上报）
- Chrome Developers：Interaction to Next Paint 的测量口径
