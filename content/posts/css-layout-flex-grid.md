---
title: Flex 与 Grid 布局速查
slug: css-layout-flex-grid
date: 2026-11-04
description: 一维用 Flex、二维用 Grid：两者核心属性对照表、常见布局的配方代码，以及 flex 的收缩计算、Grid 的轨道与网格线这些容易搞错的细节。
category: 前端开发
tags: [CSS, 布局, 前端]
---

导航条、卡片墙、整页骨架、居中的那个按钮，每一处都摆着一道二选一：交给 Flex 还是 Grid。真按「一维与二维」判完还是常犯嘀咕，因为两者的属性名重叠得厉害，而算错的往往是细节——写了 shrink 却发现收缩比例不是自己写下的数字。文章先给一句判定原则和两张对照表，再钻进收缩分配、轨道单位与网格线定位，最后是能直接抄走的配方与兼容性提醒。

## 选哪个：一句话原则

- **Flex**：一维布局，沿一条主轴排布，元素大小由内容和 `flex` 属性决定。适合导航栏、按钮组、表单行、垂直居中。
- **Grid**：二维布局，先划好行和列的轨道，再把元素放进去。适合整页框架、卡片网格、图表区域。

两者不是替代关系。实际项目里常见的是 Grid 搭骨架、Flex 排内部。

## 属性对照

| 能力 | Flex | Grid |
|---|---|---|
| 容器声明 | `display: flex` | `display: grid` |
| 主轴方向 | `flex-direction: row \| column` | `grid-template-columns / rows` |
| 主轴对齐 | `justify-content` | `justify-content` / `justify-items` |
| 交叉轴对齐 | `align-items` | `align-items` / `align-content` |
| 子项对齐 | `align-self`、`margin: auto` | `justify-self`、`align-self` |
| 间距 | `gap` | `gap`（`row-gap` + `column-gap`） |
| 换行 | `flex-wrap: wrap` | 轨道自动换行（`repeat(auto-fit, ...)`） |
| 排序 | `order` | `order`（也支持） |
| 空间分配 | `flex-grow / flex-shrink / flex-basis` | `fr` 单位 + `minmax()` |

## Flex 速查

```css
.nav {
  display: flex;
  flex-direction: row;        /* row | row-reverse | column | column-reverse */
  flex-wrap: nowrap;          /* 默认不换行，子项会被压缩 */
  justify-content: space-between; /* 主轴：flex-start | center | space-between | ... */
  align-items: center;        /* 交叉轴：拉伸/居中/基线 */
  gap: 12px;
}
```

子项上最常用的是 `flex: 1`，它等价于 `flex: 1 1 0%`：

| 写法 | 展开 | 含义 |
|---|---|---|
| `flex: 1` | `1 1 0%` | 可放大、可缩小，基准尺寸为 0 |
| `flex: auto` | `1 1 auto` | 基准取内容宽度，再分配剩余空间 |
| `flex: none` | `0 0 auto` | 不放大不缩小，尺寸由内容决定 |
| `flex: 0 1 auto` | 默认值 | 不放大，空间不够就缩 |

**坑一：`flex: 1` 和 `flex: auto` 的宽度差别。** 三个子项分别是长文本时，`flex: auto` 的基准宽度是内容宽度，长文本占更多空间；`flex: 1` 基准是 0，三项严格等宽。要严格等宽就用 `flex: 1`，加 `min-width: 0`。

**坑二：flex 子项默认 `min-width: auto`。** 这意味着内容（长单词、`pre`、`img`）会撑住子项，不让你缩到更小，导致溢出。解决办法：

```css
.item {
  flex: 1;
  min-width: 0;   /* 允许缩小到内容宽度以下 */
}
```

**坑三：margin: auto 可以吸走剩余空间。** Flex 里的 `margin: auto` 会吃掉所有空闲空间，做「左边一组、右边一个」很方便：

```css
.toolbar { display: flex; }
.toolbar .push-right { margin-left: auto; }
```

## 收缩是怎么算的

空间不够时，Flex 按 `flex-shrink` 加权分配负空间。这里容易误解：**权重是 `flex-shrink × flex-basis`**，不是单纯的 `flex-shrink`。

举例：两个子项基准都是 200px，容器 300px，需要收缩 100px。若 `shrink` 分别是 1 和 2，则权重是 200 和 400，按 1:2 分，分别收缩 33px 和 67px，最终宽 167px 和 133px。

知道这个公式，就不会奇怪为什么「我明明写了 shrink: 1 和 shrink: 3，结果不是 1:3」。

## Grid 速查

```css
.layout {
  display: grid;
  grid-template-columns: 240px 1fr;      /* 固定 + 自适应 */
  grid-template-rows: 64px 1fr 48px;
  gap: 16px;
  grid-template-areas:
    "sidebar header"
    "sidebar main"
    "sidebar footer";
}
.sidebar { grid-area: sidebar; }
.main    { grid-area: main; }
```

几个关键单位与函数：

| 写法 | 含义 |
|---|---|
| `1fr` | 一份剩余空间 |
| `minmax(200px, 1fr)` | 不小于 200px，最大吃满剩余空间 |
| `repeat(3, 1fr)` | 重复三列 |
| `repeat(auto-fill, minmax(240px, 1fr))` | 自动填列，列数由容器宽度决定 |
| `auto-fit` | 同 `auto-fill`，但空轨道会折叠（只剩一项时会撑满） |

响应式卡片网格是 Grid 最实用的场景，一行搞定：

```css
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px;
}
```

**坑四：`1fr` 不等于「不被内容撑开」。** `1fr` 的实际最小尺寸是 `min-content`，长文本会把轨道撑破。想真正限制用 `minmax(0, 1fr)`。

**坑五：Grid 的 `gap` 和旧式负 margin 方案不兼容。** 现代浏览器已全面支持 `gap`，不需要再写 `margin: -8px` 那套。

## 网格线与放置

Grid 的线从 1 开始编号，负值从末尾倒数，`-1` 指最后一条线：

```css
.item {
  grid-column: 1 / -1;      /* 从第一列横跨到最后，即整行 */
  grid-row: 2 / 4;          /* 跨第 2、3 行 */
}
.item-a {
  grid-column: 2 / span 2;  /* 从第 2 列开始，占 2 列 */
}
```

自动放置的默认行为是 `grid-auto-flow: row`（按行填），改成 `column` 按列填；配合 `dense` 可以让小元素回填空洞，但会打乱 DOM 顺序，影响可访问性，慎用。

## 垂直居中的几种写法

```css
/* Flex：最常用 */
.center { display: flex; align-items: center; justify-content: center; }

/* Grid：代码最短 */
.center { display: grid; place-items: center; }

/* 单元素绝对定位 */
.center {
  position: absolute;
  inset: 0;
  margin: auto;
  width: max-content;
  height: max-content;
}
```

`place-items: center` 是 `align-items` + `justify-items` 的简写，在 Grid 里对网格项生效。

## 常用布局配方

**页头 + 内容 + 吸底页脚**：Grid 三行，中间 `1fr` 撑满剩余高度。

```css
.page {
  display: grid;
  grid-template-rows: auto 1fr auto;
  min-height: 100vh;
}
```

这里用 `min-height` 而不是 `height`，内容超过一屏时页面还能正常滚动。

**后台布局：固定侧栏 + 自适应主区**。侧栏不参与 `fr` 分配，主区用 `minmax(0, 1fr)` 防止长表格把布局撑破。

```css
.admin {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  min-height: 100vh;
}
```

**表单行：标签固定宽，控件自适应。**

```css
.field { display: flex; align-items: center; gap: 8px; }
.field label { flex: 0 0 96px; }
.field input { flex: 1; min-width: 0; }
```

**工具栏：左侧一组、右侧一组。**

```css
.toolbar { display: flex; align-items: center; gap: 8px; }
.toolbar .spacer { margin-left: auto; }
```

**卡片网格等高**：Grid 的行默认就是最高的那张卡片的高度，配合 `align-items: stretch`（默认值）即可等高。想让内容底部对齐，卡片内部再用 Flex 纵向排列：

```css
.card { display: flex; flex-direction: column; }
.card .body { flex: 1; }
.card .actions { margin-top: auto; }
```

## 细节补充

**Flex 的 `gap` 与 `margin` 不能互相替代。** 用 `gap` 只在子项之间留空，首尾不留；用 `margin-right` 会在最后一个子项上多出空白，得额外用 `:last-child` 清掉。

**Grid 的 `min-content` 与 `max-content`。** `min-content` 是元素能缩到的最小宽度（最长单词宽度），`max-content` 是不换行时的宽度。做「表头不换行、列宽随内容」的表格时很好用。

**`order` 不影响可读性但要慎用。** 视觉顺序和 DOM 顺序不一致时，键盘 Tab 顺序和屏幕阅读器读到的顺序还是 DOM 顺序，会造成可访问性问题。涉及交互元素时，尽量用 DOM 顺序表达布局顺序。

**`position: absolute` 的定位上下文。** 绝对定位元素的百分比参照最近的非 static 祖先，如果忘了给父级加 `position: relative`，它会跑到视口上去。

**Flex 与 Grid 的 `align-content` 只在多行/多列时生效。** 单行 Flex 容器设置 `align-content` 没有任何效果，这是新手最常见的困惑之一；要控制单行的交叉轴对齐用 `align-items`。

## 响应式与断点

两种布局配合媒体查询就够用了，不需要引入栅格框架。常见断点按内容断而不是按设备断：先在窄屏写单列，宽度够放下两列时加断点。

```css
.grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
}

@media (min-width: 640px) {
  .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (min-width: 1024px) {
  .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
```

如果列宽是固定的、只关心「能放几列」，用 `repeat(auto-fit, minmax(240px, 1fr))` 可以省掉所有媒体查询，浏览器自己算列数。这类写法在卡片列表里几乎总是比手写断点更好。

侧栏的响应式可以借助 Grid 的 `auto-fit` 或者容器查询。容器查询（`@container`）在近年的浏览器已可用，它让组件按自身容器宽度而不是视口宽度调整，复用性更好：

```css
.card-list { container-type: inline-size; }

@container (min-width: 400px) {
  .card { display: flex; gap: 12px; }
}
```

## 打印与兼容

Flex 和 Grid 的现代特性支持度已经很好，但几个细节要注意：

- **`gap` 在 Flex 上的支持**：Chrome 84+、Safari 14.1+、Firefox 63+，需要兼容更老的浏览器时只能用 margin 方案。
- **`inset` 简写**：等价于 `top/right/bottom/left`，Safari 14.1 起支持。
- **`aspect-ratio`**：Chrome 88+，做图片占位很方便。
- **`place-items` / `place-content`**：是 `align-*` 和 `justify-*` 的简写，Grid 和 Flex 都支持。

另外，Flex 布局在**打印样式**里经常出问题：某些浏览器打印时会忽略 `flex-direction: column` 的顺序或者把 flex 项拆到不同页。打印样式里回退成 `display: block` 是最稳的做法。

## 常见坑总结

- Flex 子项 `min-width: auto` 导致溢出，记得 `min-width: 0`。
- `flex-shrink` 的权重受 `flex-basis` 影响，不是线性比例。
- `flex-wrap: wrap` 之后 `align-content` 才生效，默认是 `stretch`。
- Grid 里 `1fr` 的最小值是 `min-content`，严格限制要用 `minmax(0, 1fr)`。
- Grid 容器上 `justify-items` 控制子项在轨道内的对齐，`justify-content` 控制整个网格在容器内的对齐，两者别混。

## 参考资料

- MDN：CSS Flexible Box Layout、CSS Grid Layout
- W3C：CSS Flexible Box Layout Module Level 1、CSS Grid Layout Module Level 1
- 《CSS 世界》《CSS 新世界》（张鑫旭）
- web.dev：Learn CSS Grid
