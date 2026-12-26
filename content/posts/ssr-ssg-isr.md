---
title: SSR、SSG 与 ISR：渲染模式选型
slug: ssr-ssg-isr
date: 2026-10-18
description: 从渲染时机与缓存策略出发，对比 CSR、SSR、SSG 与 ISR 的成本结构和适用页面，并讲清水合、数据过期与首屏性能上的工程取舍。
category: 前端开发
tags: [渲染模式, SSR, 架构]
---

CSR、SSR、SSG、ISR 的区别其实只有一个：HTML 在什么时候生成。渲染时机一挪，服务端的每请求开销、数据新鲜度和首屏表现就全变了。这篇把四种模式的成本结构摆在一起比较，说明 SSG 只是 ISR 的特例、revalidate 之后如何后台重生成，再谈流式渲染与选择性水合、数据获取与缓存的分层，给出一份能直接照着走的选型清单。

## 渲染时机决定成本

四种渲染模式的区别只有一个：**HTML 在什么时候生成**。

| 模式 | 生成时机 | 每请求服务端开销 | 数据新鲜度 | 适合页面 |
|---|---|---|---|---|
| CSR | 浏览器里 | 无 | 实时 | 后台、强交互应用 |
| SSR | 每次请求 | 有（渲染 + 取数） | 实时 | 个性化、需登录的页面 |
| SSG | 构建时 | 无（走静态文件） | 构建时的快照 | 文档、博客、营销页 |
| ISR | 构建时 + 后台按需重生成 | 无（除回源那次） | 可配置 | 内容更新频繁的静态页 |

CSR 把渲染成本从服务端搬到客户端，首屏要等 JS 下载执行完，SEO 也差；SSR 反过来，服务端出 HTML，首屏快、SEO 好，但每个请求都要渲染一遍，服务端成本随流量线性增长；SSG 把渲染提前到构建，成本降到几乎为零，代价是内容只在构建时更新。

> 选择渲染模式不是技术偏好问题，是「这份内容的更新频率」与「访问量」的乘积决定的问题。内容天天变、访问量又大，就需要 ISR 这种「缓存 + 后台重生成」的折中。

## SSG 与 ISR 的关系

SSG 是 ISR 的特例。ISR（增量静态再生成）在静态文件的基础上加了一条规则：文件存在就先返回，超过 `revalidate` 时间后在后台重新生成，下一个请求拿到新版本。

```js
// Next.js App Router：revalidate 决定页面多久后台重生成一次
export const revalidate = 60; // 单位秒

export default async function Page({ params }) {
  const post = await fetchPost(params.slug); // 数据会在构建与重生成时取
  // 等价于 JSX：return <article>{post.content}</article>
  return React.createElement('article', null, post.content);
}

// 按需重生成：内容发布后立刻刷新指定路径，而不是等定时器
import { revalidatePath } from 'next/cache';

export async function publish(formData) {
  await savePost(formData);
  revalidatePath('/posts/[slug]', 'page'); // 只失效相关页面
}
```

关键点是「先返回旧内容、后台更新」：用户不会等渲染，看到的可能是上一个版本的页面。这个取舍换来了稳定的一次性响应时间，但要求业务能接受短暂的数据延迟。

## SSR 的真实成本

SSR 不是「免费的首屏优化」，它的代价往往被低估：

- **服务端 CPU 成本**：每次请求都要执行组件树、取数据、拼 HTML。并发上来后需要扩容，成本远高于静态文件。
- **必须等数据**：页面里有几个串行请求，TTFB 就会累加。要并行取数，或者用流式渲染（`<Suspense>`）把慢的部分先吐出来。
- **水合（hydration）成本**：HTML 到了浏览器，还要再执行一遍 JS 把事件挂上。这段时间页面「看得见但点不动」，是 INP 变差的常见原因。
- **环境差异**：服务端没有 `window`、`document`，代码里访问这些全局对象会在渲染时报错，需要判断运行环境或放进 effect。

```js
// 水合不一致的典型原因：服务端与客户端的渲染结果不同
function Clock() {
  const [now, setNow] = useState(() => Date.now()); // 服务端和客户端各算一次
  // ...
}
```

服务端渲染出的时间是构建/请求那一刻，客户端水合时又算了一次，两者不同 → React 报水合错误。涉及时间、随机数、浏览器环境的渲染，要么在 `useEffect` 里更新，要么用 `suppressHydrationWarning` 显式声明差异。

> 水合错误的本质是「两份渲染结果不一致」。它不会让页面白屏，但会让 React 放弃复用服务端 HTML，整个子树重新渲染一遍，SSR 的性能收益就被抵消了。

## 流式渲染与选择性水合

React 18 起，SSR 支持流式渲染：服务端先把已经准备好的部分（外壳、布局）发出去，慢的部分用 `<Suspense>` 占位，数据好了再补发一个 chunk。浏览器收到 chunk 就插入 DOM，不需要等整页渲染完。

```js
export default function Page() {
  // 等价于 JSX：
  // <Layout>
  //   <Header />
  //   <Suspense fallback={<Skeleton />}><Comments /></Suspense>
  // </Layout>
  return React.createElement(
    Layout,
    null,
    React.createElement(Header, null),
    // 慢数据：外壳先发出，Comments 就绪后再流式补上
    React.createElement(Suspense, { fallback: React.createElement(Skeleton) },
      React.createElement(Comments)
    )
  );
}
```

配合选择性水合（`React.lazy` + `Suspense`），首屏的 JS 也可以分片下载与执行，把「看得见但点不动」的时间压短。

## 选型清单

实际项目的页面通常不是单一模式，按页面类型分配：

- **内容页（博客、文档、商品详情）**：SSG，内容变化频繁时加 ISR；
- **列表页 / 搜索页**：SSR 或客户端渲染 + 数据请求库缓存，取决于 SEO 需求；
- **登录后的页面（订单、后台）**：CSR，SEO 无价值，个性化程度高；
- **营销活动页**：SSG，发版即静态文件，CDN 直接服务。

一个务实的判断顺序是：先问「这个页面需要被搜索引擎收录吗」，再问「内容多久变一次」，最后问「能不能接受短暂的数据延迟」。三个答案基本能定位到具体模式。

## 数据获取与缓存的分层

渲染模式只决定 HTML 什么时候生成，数据怎么取、取几次，是另一套决策。同一份数据在一个请求里被多个组件用到，如果不做缓存，就会重复请求；同一个页面被多次访问，如果每次都回源，就等于放弃了缓存带来的收益。

框架层面通常提供请求级缓存：同一次渲染中相同的请求会被去重，跨请求的缓存则需要显式声明。这两层要分清，否则容易出现「数据不更新」或「数据请求风暴」两种极端。

| 缓存层 | 作用范围 | 失效方式 |
|---|---|---|
| 请求内去重 | 单次渲染 | 渲染结束即失效 |
| 数据缓存 | 跨请求 | 时间或标签失效 |
| 页面缓存（ISR） | 跨请求，整页 | `revalidate` 或按需重生成 |
| CDN 缓存 | 跨用户 | 响应头或主动刷新 |

分层之后，页面性能的问题通常落在「哪一层的缓存没有命中」，而不是「渲染模式选错了」。SSR 页面加上数据缓存与页面缓存之后，实际成本可以接近 SSG，这是很多项目的正确做法。

## 常见坑

- **把 SSR 当成万能优化**：服务端渲染只解决首屏与 SEO，交互响应（INP）仍然取决于客户端 JS 体积。
- **SSR 里用 `useEffect` 取数**：effect 不在服务端执行，数据只在客户端拿到，首屏 HTML 里没有内容，等于白做了 SSR。数据要在服务端取，用框架提供的数据获取函数。
- **ISR 的时间设得太短**：`revalidate` 设为几秒会让重生成请求不断打到后端，等于用 SSR 的成本换 SSG 的形态。
- **忽略缓存头**：SSR 页面默认不缓存，压测时 TTFB 会暴露真实成本；确认内容与用户无关时，可以用 CDN 缓存整个页面。
- **开发环境与生产行为不同**：开发模式下页面每次都重新渲染，ISR 的重生成行为看不到，必须用生产构建验证。
- **`revalidatePath` 作用域过大**：按路径全量失效会让所有页面同时回源，形成缓存击穿。

## 参考资料

- Next.js 官方文档：Rendering（SSR、SSG、ISR、Streaming 的对比与用法）
- Next.js 官方文档：`revalidatePath`、`revalidateTag`、`fetch` 缓存选项
- React 官方文档：`renderToString` 与流式渲染 API、`hydrateRoot`
- web.dev：Rendering on the Web（客户端渲染与服务端渲染的取舍）
