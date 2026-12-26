---
title: React 状态管理：Context、Redux 与 Zustand
slug: react-state-management
date: 2026-10-25
description: 从状态分类出发比较 Context、Redux 与 Zustand 的模型差异、更新粒度与样板成本，给出选型边界和几个高频误用场景。
category: 前端开发
tags: [React, 状态管理, 架构]
---

一个展开收起、一份服务端列表、一个登录态，如果全塞进同一个全局 store，最后堆出一堆手写的加载与失效判断。状态放在哪，往往比用哪个库更决定体验。这篇先把状态按局部、服务端、全局、可派生、URL 分类，再比较 Context、Redux、Zustand 三者的模型差异和更新粒度，指出 Context 只负责跨层传值而不做更新优化，并列出几个高频误用的场景。

## 先给状态分类

讨论「要不要上 Redux」之前，先把手上的状态分个类，否则很容易把本该属于组件的东西塞进全局：

| 类型 | 例子 | 合适的位置 |
|---|---|---|
| 局部 UI 状态 | 展开 / 收起、输入框草稿 | `useState`，就在组件里 |
| 服务端状态 | 列表数据、详情、分页 | 数据请求库（React Query、SWR） |
| 全局客户端状态 | 登录态、主题、购物车 | 状态管理方案 |
| 可派生的值 | 过滤后的列表、总价 | 不存，直接算 |
| URL 状态 | 筛选条件、页码、tab | 路由查询参数 |

这张表能解决大概一半的选型问题。**服务端状态和客户端状态的更新方式完全不同**：前者需要缓存、失效、重新验证、去重，后者需要同步、可预测、可持久化。用同一套 store 管两者，最终会写出大量手写的 loading / error / 失效逻辑。

> 状态管理的第一原则不是「统一管理」，而是「把状态放在最小可用的作用域里」。全局化的每一步都在扩大依赖，也都在放大重渲染范围。

## Context 不是状态管理

`Context` 是依赖注入工具，只负责「跨层级传值」，它本身不提供更新优化。所有消费该 Context 的组件，在 Provider 的 value 变化时都会重渲染，哪怕只用到其中一个字段。

```js
// 差：value 每次渲染都是新对象，全部消费者都跟着重渲染
function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [theme, setTheme] = useState('light');
  // 等价于 <AppContext.Provider value={{ user, theme, setUser, setTheme }}>{children}</AppContext.Provider>
  return React.createElement(
    AppContext.Provider,
    { value: { user, theme, setUser, setTheme } },
    children
  );
}

// 好：拆成两个 Context，各自只管一件事，theme 变化不影响 user 消费者
function SplitProvider({ children }) {
  return React.createElement(
    UserProvider,
    null,
    React.createElement(ThemeProvider, null, children)
  );
}
```

拆 Context、拆 state、用 `useMemo` 稳定 value，是 Context 场景下唯一有效的手段。如果需要「只有某个字段变时才重渲染某个组件」，那 Context 已经不合适了，这就是 Redux 选择器和 Zustand 订阅存在的理由。

## Redux 的模型：可预测的单一数据流

Redux 的三条约束是：单一 store、状态只读、只能通过 reducer 变更。

```js
// 现代 Redux Toolkit 写法：createSlice 同时生成 action 与 reducer
const todosSlice = createSlice({
  name: 'todos',
  initialState: { items: [], filter: 'all' },
  reducers: {
    added(state, action) {
      // 内部用 Immer，写起来像直接改，实际产出新对象
      state.items.push(action.payload);
    },
    toggled(state, action) {
      const todo = state.items.find((t) => t.id === action.payload);
      if (todo) todo.done = !todo.done;
    },
  },
});

// 选择器：只订阅需要的字段，避免无关更新
const selectVisibleTodos = (state) =>
  state.todos.items.filter((t) => state.todos.filter === 'all' || t.done);

const visible = useSelector(selectVisibleTodos);
```

它的价值在可预测性与可回溯性：所有变更都是 action，action 可以记录、重放、做时间旅行调试；逻辑与界面分离，适合多人协作的大项目。代价是样板代码、学习曲线，以及「一切都要过一遍 reducer」的仪式感。

> Redux 的收益随团队规模和状态复杂度增长，也随项目规模一起消失。三五个人、十几个组件的项目上 Redux，收益通常抵不过维护成本。

## Zustand 的模型：外部 store + 订阅

Zustand 把 store 做成一个普通的闭包对象，组件用 `useStore(selector)` 订阅其中的切片。没有 Provider，没有 action 常量，也没有 dispatch 的中间层：

```js
import { create } from 'zustand';

const useCartStore = create((set, get) => ({
  items: [],
  add: (sku) => set((state) => ({ items: [...state.items, sku] })),
  total: () => get().items.reduce((sum, item) => sum + item.price, 0),
}));

function CartBadge() {
  // 只订阅长度：items 数组变了但长度没变时，这个组件不重渲染
  const count = useCartStore((state) => state.items.length);
  // 等价于 return <span>{count}</span>
  return React.createElement('span', null, count);
}
```

订阅粒度由 selector 决定，比较用 `Object.is`。返回新对象时要小心：

```js
// 差：每次调用都返回新数组，无限重渲染
const badNames = useCartStore((state) => state.items.map((i) => i.name));

// 好：返回稳定引用，或使用 shallow 比较
import { useShallow } from 'zustand/react/shallow';
const goodNames = useCartStore(useShallow((state) => state.items.map((i) => i.name)));
```

## 三者对照

| 维度 | Context | Redux Toolkit | Zustand |
|---|---|---|---|
| 定位 | 依赖注入 | 状态容器 + 可预测数据流 | 轻量外部 store |
| 更新粒度 | 消费整个 value | selector + `useSelector` | selector + 订阅 |
| 样板代码 | 少 | 多 | 很少 |
| 中间件 / 插件 | 无 | 生态丰富（RTK Query、devtools） | 少量（devtools、persist） |
| 时间旅行调试 | 不支持 | 支持 | 借助 devtools 中间件有限支持 |
| 学习成本 | 低 | 中 | 低 |
| 适合场景 | 主题、登录态等低频变化 | 复杂业务规则、多人协作 | 中小型应用、快速迭代 |

一个务实的组合是：**服务端状态交给数据请求库，全局客户端状态用 Zustand 或 Redux，跨层级低频值用 Context，局部状态留在组件里**。四层各管一段，互不越界。

## 常见坑

- **把服务端数据放进全局 store**。手动管理 loading / error / 缓存失效，等于重写一个残缺的 React Query。真正需要的是「缓存键 + 失效策略」。
- **派生数据也存一份**。`filteredList`、`total` 存进 store，就得在每次源数据变化时同步更新，漏一次就出现不一致。用 selector 计算。
- **在 selector 里做重计算**。selector 每次 store 变化都会跑，重逻辑要么 `useMemo`，要么用记忆化的 selector（`createSelector`）。
- **一个巨大的 store**。所有状态放一个 slice，任何变更都会让所有 selector 重算。按业务域拆分 slice，用 `combineReducers` 组合。
- **用 Context 传一个每秒变化的值**。计时器、鼠标位置这类高频值放 Context，会让整棵子树每秒重渲染一遍；应该订阅在真正需要它的最小节点上。
- **忘记清理订阅**。Zustand 的 `subscribe` 在 `useEffect` 里手动调用时必须返回清理函数，否则组件卸载后仍在跑。

```js
// 组件外订阅也要清理
useEffect(() => {
  const unsub = useCartStore.subscribe((state) => {
    document.title = `购物车 ${state.items.length}`;
  });
  return unsub; // 不返回，卸载后仍会更新
}, []);
```

## 更新粒度决定体验

选型时最容易被低估的是更新粒度：一次状态变更会让多少组件重渲染。三种方案的差异在这里最明显。

Context 的粒度是「整个 value」，所以高频变化的值放进去就是灾难；Redux 与 Zustand 的粒度是「selector 的返回值」，理论上只有真正用到变化的组件会更新，前提是 selector 返回稳定引用。

```js
// 差：返回新对象，Object.is 永远不等，store 任何变化都触发重渲染
const bad = useAppStore((s) => ({ user: s.user, theme: s.theme }));

// 好：分别订阅两个原子值，各自独立比较
const user = useAppStore((s) => s.user);
const theme = useAppStore((s) => s.theme);
```

这个坑在 Redux 里同样存在，只是历史上很多人用 `shallowEqual` 的比较函数绕开。现代做法是多个 `useSelector` 分别取值，或者使用 `createSelector` 做记忆化。

粒度问题还有一个隐蔽来源：列表渲染。即使每个子组件都只订阅自己那一行，父组件因为订阅了整份数组而重渲染时，子组件仍然会跟着执行一遍函数体。解决办法是把行组件包在 `memo` 里、让行只接收 id 并自己订阅对应数据，或者把列表虚拟化，只渲染视口内的行。选型解决不了这个问题，它属于组件结构的设计问题。

## 从 store 回到组件

还有一类状态被普遍高估：那些「只在某一个页面内共享」的状态。跨页面要持久化、要序列化的才值得进全局 store，页面内共享用 Context 加一层局部 store 就够了。反过来，把状态放进 URL 往往是最省事的方案——刷新不丢、能分享、能前进后退，浏览器已经帮你实现了持久化。

判断标准可以简化成三问：这个值需要跨页面存活吗？需要被多个不相邻的组件读写吗？需要被记录和重放吗？三个答案都是「否」时，它大概就该待在组件里。

迁移也有顺序可循：先把服务端数据搬进数据请求库，再把只在局部共享的状态下沉或改成 Context，最后剩下的那部分才需要全局 store。按这个顺序做，往往会发现原本打算引入的 store 只剩下一两个字段，用 Zustand 一行代码就能收尾，不必背上整套架构。

## 参考资料

- Redux 官方文档：Redux Toolkit 快速开始、Usage Guide
- Zustand 官方文档：Selectors、useShallow、Transient Updates
- React 官方文档：在传递数据时使用 Context、你可能不需要 Effect
- TkDodo：React Query 与「服务端状态 vs 客户端状态」的区分
