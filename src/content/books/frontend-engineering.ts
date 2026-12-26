import type { Book } from '@/lib/books';

/** 《现代前端工程》：平台机制优先于框架 API，工程规范以官方标准为依据。 */
export const frontendEngineeringBook: Book = {
  slug: 'frontend-engineering',
  title: '现代前端工程',
  subtitle: '浏览器、类型系统、组件化与交付：Web 应用的完整生命周期',
  category: '前端开发',
  audience:
    '适合已经能够使用 HTML、CSS 和 JavaScript 编写页面的读者。第一部分建立平台机制，第二、三部分再进入 TypeScript 和 React；不依赖特定 UI 组件库。框架版本会变化，浏览器的事件、渲染、缓存与安全边界则构成长期基础。',
  preface: [
    '前端工程并非把组件和构建工具简单拼接起来。应用交付到浏览器后，要经历解析、布局、绘制与合成；用户的输入进入事件循环，状态变化驱动组件更新，网络缓存与安全策略又约束资源如何共享。理解这些过程，才能解释性能、兼容性与交互问题。',
    '本书先讨论 Web 平台，再讨论类型系统和组件状态，最后进入构建、渲染模式与交付。React 用作组件化的实例，但其调度与更新机制放回浏览器任务、渲染流水线中理解；工具链章节比较输入、输出与约束，而不是只罗列配置项。',
    '规范来源优先采用 ECMAScript、TypeScript、W3C、WHATWG、MDN 和框架官方文档。性能示例应注明浏览器、设备和网络条件；安全边界则由浏览器强制执行，不能由前端代码单方面改变。',
  ],
  references: [
    { title: 'MDN Web Docs', author: 'Mozilla 与 Web 文档贡献者', note: 'HTML、CSS、DOM、Web API、性能与安全的持续参考' },
    { title: 'ECMAScript Language Specification 与 TypeScript Handbook', author: 'Ecma International / Microsoft', note: '语言语义与类型系统的主要依据' },
    { title: 'React 官方文档', author: 'React 团队', note: '组件、状态、渲染与并发现代特性的官方说明；react.dev' },
    { title: 'High Performance Browser Networking', author: 'Ilya Grigorik', note: '网络、浏览器性能与传输优化的公开在线书' },
    { title: 'web.dev 与 Vite / webpack 官方文档', author: 'Google Chrome / 各工具维护者', note: '性能指标、模块构建与开发服务器的实现参考' },
  ],
  parts: [
    {
      title: '第一部分 Web 平台',
      subtitle: '从文档、样式与事件到浏览器渲染',
      chapters: [
        { slug: 'css-specificity-cascade', title: '层叠、优先级与样式作用域' },
        { slug: 'css-layout-flex-grid', title: '现代布局：格式化上下文、Flex 与 Grid' },
        { slug: 'dom-event-and-delegation', title: 'DOM 事件模型与事件委托' },
        { slug: 'event-loop', title: '事件循环：任务、微任务与渲染时机' },
        { slug: 'browser-rendering-pipeline', title: '浏览器渲染：从 DOM 到屏幕像素' },
        { slug: 'browser-security-sop-csp', title: '同源策略、跨源访问与内容安全策略' },
      ],
    },
    {
      title: '第二部分 类型系统',
      subtitle: '静态类型、抽象与类型推导',
      chapters: [
        { slug: 'typescript-type-system', title: 'TypeScript 类型系统：结构、联合与收窄' },
        { slug: 'typescript-generics-infer', title: '泛型、条件类型与类型推导' },
      ],
    },
    {
      title: '第三部分 组件化与状态',
      subtitle: '声明式界面、更新机制与状态边界',
      chapters: [
        { slug: 'react-rendering', title: 'React 渲染：状态更新与协调过程' },
        { slug: 'virtual-dom-and-fiber', title: '虚拟 DOM 与 Fiber：可中断的工作调度' },
        { slug: 'hooks-closure-pitfalls', title: '函数组件、闭包与依赖关系' },
        { slug: 'react-state-management', title: '应用状态：局部、共享与服务端状态' },
      ],
    },
    {
      title: '第四部分 构建、交付与性能',
      subtitle: '模块图、输出产物、渲染模式与性能测量',
      chapters: [
        { slug: 'webpack-vite-bundler', title: '模块构建：依赖图、开发服务与生产产物' },
        { slug: 'ssr-ssg-isr', title: '服务端渲染、静态生成与增量再生成' },
        { slug: 'http-cache-and-cdn-frontend', title: '应用缓存：HTTP、Service Worker 与 CDN' },
        { slug: 'web-vitals-performance', title: 'Web 性能：Core Web Vitals 与测量方法' },
        { slug: 'webassembly-intro', title: 'WebAssembly：模块、边界与适用场景' },
      ],
    },
  ],
};
