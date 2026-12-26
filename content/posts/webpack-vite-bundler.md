---
title: 打包器原理：Webpack 与 Vite
slug: webpack-vite-bundler
date: 2026-10-24
description: 从模块图、loader 与 plugin 的分工讲起，对比 Webpack 的打包式构建与 Vite 的依赖预构建加原生 ESM 开发服务，并给出各自适用场景与常见坑。
category: 前端开发
tags: [构建工具, Webpack, Vite]
---

项目越大，改一行代码等浏览器刷新的时间就越长，症结不在机器慢，而在开发服务器必须先把整张模块图算完才能吐出第一个字节。Webpack 从入口递归解析依赖、切块输出；Vite 让开发期不打包，交给依赖预构建与浏览器原生 ESM。这篇从 loader 与 plugin 的分工讲起，对比两套模型在启动、热更新与树摇上的表现，并给出各自的适用场合与常见坑。

## 打包器要解决的问题

浏览器原生只认识 ESM，但真实项目里有 TypeScript、JSX、SCSS、图片、字体、`node_modules` 里的 CommonJS 包。打包器的职责就是把这些东西统一成浏览器能跑的形式，同时解决三个问题：

1. **模块解析**：`import './a'` 到底是哪个文件，`react` 从 `node_modules` 的哪个入口拿。
2. **转换**：把非 JS 语言、非标准语法编译成 JS。
3. **产物组织**：分块、压缩、指纹、按需加载。

前两条是开发期的刚需，第三条决定了线上性能。

## Webpack 的模型：从入口开始构建模块图

Webpack 从 `entry` 出发，递归解析每个 `import`，构建出一张模块依赖图（module graph），然后把图切分成 chunk，交给渲染层输出文件。整个过程发生在内存里，改一个文件就要重新走一遍相关路径。

核心是两个扩展点，分工明确：

| 概念 | 作用对象 | 常见用途 |
|---|---|---|
| loader | 单个模块文件 | `ts-loader` 编译 TS、`css-loader` 处理 CSS、`babel-loader` 转译 |
| plugin | 整个构建生命周期 | 生成 HTML、抽取 CSS、压缩产物、分析体积 |
| entry / output | 构建起点与出口 | 多入口、文件名指纹 |
| optimization | 产物策略 | `splitChunks` 拆包、`runtimeChunk` 分离运行时代码 |

loader 是「函数链」，从右到左执行，前一个的输出是后一个的输入；plugin 是「钩子」，挂在 `compiler` 和 `compilation` 上，能在打包的各个阶段干预。理解这个区别，配置就不会写错地方：想改某个文件的编译方式就写 loader，想改整个构建的行为就写 plugin。

```js
// webpack.config.js：loader 链 + 拆包策略
module.exports = {
  entry: './src/index.tsx',
  module: {
    rules: [
      { test: /\.tsx?$/, use: 'ts-loader', exclude: /node_modules/ },
      { test: /\.css$/, use: ['style-loader', 'css-loader'] },
    ],
  },
  optimization: {
    splitChunks: {
      cacheGroups: {
        // 第三方依赖单独成块：业务代码改动不会让 vendor 缓存失效
        vendor: { test: /node_modules/, name: 'vendors', chunks: 'all' },
      },
    },
  },
};
```

## 为什么开发服务器会越来越慢

Webpack 的 dev server 把产物放在内存里，但它仍然要把整个模块图构建一遍。项目大了之后，启动要几十秒，改一个文件触发增量构建，几十个 loader 依次跑下来，热更新也要几秒才到浏览器。

根因是「先打包，再服务」这个模式：浏览器在拿到第一个字节之前，必须等打包器把图算完。

> Webpack 的慢不是实现得差，而是模式决定的。在 ESM 出现之前，浏览器没法自己解析 `import`，所以只能由打包器代劳。当浏览器原生支持 ESM 之后，开发期就不再需要这一步了。

## Vite 的模型：开发期不打包

Vite 把开发与生产拆成了两条路：

- **开发期**：不打包。浏览器直接请求 ESM，Vite 作为服务器按需转换单个文件，一次只处理一个请求。
- **生产期**：用 Rollup 打包。产物仍是静态文件，与 Vite 的开发模式无关。

这里有个关键问题：`node_modules` 里很多包是 CommonJS，浏览器不认识；而且 `import { debounce } from 'lodash-es'` 会触发几百个请求。Vite 用**依赖预构建**解决——启动时用 esbuild 把依赖转成 ESM 并合并成少量文件，结果缓存在 `node_modules/.vite` 里，只有 lockfile 变化时才重做。

剩下的请求量问题靠缓存与 `304` 协商，浏览器缓存住转换后的模块。所以改一个 `.tsx` 文件，只有那一个文件需要重新编译，耗时基本是常数级的。

```bash
# 依赖预构建产物与缓存位置
ls node_modules/.vite/deps      # 预构建后的 ESM 依赖
rm -rf node_modules/.vite       # 依赖更新异常时清掉缓存重试

# 生产构建
npm run build                   # 默认输出到 dist/
```

## 两者的对照

| 维度 | Webpack | Vite |
|---|---|---|
| 开发期启动 | 需构建完整模块图，与项目规模相关 | 启动即可用，与规模弱相关 |
| 转换方式 | loader 链 | 按需单文件转换（esbuild） |
| 生产打包 | 自带 | Rollup |
| 生态 | 极其成熟，插件数量庞大 | 生态在追赶，多数常用插件可用 |
| 配置复杂度 | 高，需要理解 loader / plugin | 低，多数场景开箱即用 |
| 特殊需求 | 微前端、自定义模块联邦、老浏览器兼容 | 标准 SPA / 库 / SSR |

Vite 不是「更快的 Webpack」，它换了一条路：**开发期利用浏览器能力，生产期利用 Rollup 的产物优化**。代价是开发模式与生产模式的模块解析路径不同，极少数「只在开发期报错」的兼容问题会出现，排查时要注意两者行为并不完全一致。

## 工程取舍

什么时候还应该用 Webpack：项目依赖大量 CJS 老包、需要 Module Federation 做微前端、需要高度定制的打包流程、或者团队已有大量 Webpack 插件资产。这些场景下迁移成本高于收益。

什么时候应该选 Vite：标准 SPA、组件库、文档站、Electron 渲染层。开发体验的提升非常明显，尤其在中大型项目上。

> 构建工具的选择不该按「新潮」来定，而该按「谁能满足你的产物要求」来定。性能指标是结果，不是标准。

## 热更新与树摇的机制

热更新（HMR）在两种工具里的实现路径不同，理解它有助于判断「为什么改了没生效」。

Webpack 的 HMR 基于模块依赖图：文件变化后，沿依赖图向上找到受影响的模块边界，重新编译这些模块，通过 WebSocket 把更新推给浏览器，浏览器用新的模块工厂替换旧模块，并在必要时向上冒泡到接受更新的边界。`module.hot.accept` 就是显式声明边界的地方，React Fast Refresh 在内部做了这件事。

Vite 的 HMR 走的是 ESM 的原生缓存失效：改一个文件，Vite 只让这个模块以及依赖它的模块的 URL 带上时间戳参数，浏览器重新请求即可。因为不存在打包好的 bundle，不需要重新构建整张图。这也是为什么 Vite 的更新延迟和项目规模关系不大。

树摇（tree shaking）依赖 ESM 的静态结构：`import` / `export` 在编译期可确定，未使用的导出可以被安全删除。前提有两个：模块是 ESM 格式、没有顶层副作用。这也是为什么 CJS 包（如 `lodash`）摇不动，而 `lodash-es` 可以；`package.json` 里的 `sideEffects: false` 就是给打包器的声明，说明这些文件删掉未使用的导出是安全的。

## 构建产物要看什么

产物不是「打出来就行」，上线前至少确认三件事：

1. **首屏关键路径上有什么**：查看入口 chunk 的体积，理想情况是业务代码加上必要的运行时，第三方库通过拆包延后加载。
2. **有没有重复依赖**：同一个库被打进多个 chunk，或者同时存在两个版本，是打包配置写错的典型表现。`webpack-bundle-analyzer` 或 `rollup-plugin-visualizer` 一眼就能看出来。
3. **sourcemap 是否可用**：线上报错要能还原到源码。生产环境的 sourcemap 应该上传到错误监控平台，而不是直接公开在产物目录里。

## 常见坑

- **把 `splitChunks` 配得过细**。拆出一堆小文件，HTTP 请求数上升；HTTP/2 多路复用能缓解，但首屏的并发请求仍有成本。经验值是 vendor 与业务各一块，路由级懒加载再拆。
- **CSS 提取顺序错乱**。Webpack 里 CSS 的顺序由 `import` 顺序和 `mini-css-extract-plugin` 决定，按需加载的样式可能覆盖全局样式。
- **`devDependencies` 与 `dependencies` 混用**。库项目里，运行时需要的依赖写进 `dependencies`，否则被别处安装后缺包。
- **`import` 全量引入**。`import _ from 'lodash'` 会把整个库打进来；`import debounce from 'lodash/debounce'` 或 `lodash-es` 才能按需。
- **环境变量泄露**。Webpack 的 `DefinePlugin`、Vite 的 `import.meta.env` 都会在构建期把值替换进代码，**只有 `VITE_` 前缀的变量会被暴露给客户端**，但一旦暴露就真的在产物里了，不要把密钥写进去。
- **构建产物路径与部署路径不一致**。`publicPath` / `base` 配错，表现为 JS 能加载但图片 404。部署在子路径时尤其常见。

## 参考资料

- Webpack 官方文档：Concepts（Entry、Output、Loaders、Plugins、Modules、Optimization）
- Vite 官方文档：Why Vite、Dependency Pre-Bundling、Build
- Rollup 官方文档：Tree-shaking、Output Options
- esbuild 官方文档：Architecture、Bundling 与 Minification
