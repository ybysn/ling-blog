# 凌 · 图书馆

一座按学科组织的个人图书馆。**Next.js 14（App Router）+ Ant Design 5 + TypeScript**，静态导出（SSG），条目以 Markdown 维护。

## 快速开始

```bash
# 安装依赖
npm install

# 本地开发（http://localhost:3000）
npm run dev

# 构建静态站点（产物在 out/）
npm run build

# 预览构建产物
npx serve out
```

> 构建前会自动执行 `scripts/validate-paths.mjs` 校验阅读路径引用，并由 `scripts/build-content-index.mjs` 生成统一内容元数据、`scripts/build-search-meta.mjs` 写入 `public/search-index.json`；构建后再运行 `scripts/build-pagefind.mjs` 生成静态分块全文索引 `out/pagefind/`。客户端合并 Pagefind 正文命中与元数据中的标题、别名、标签和拼音/首字母匹配。全文检索不可用时仍可检索元数据，并可单独重试；带哈希的 Pagefind 分块使用长期缓存，入口和版本文件保持重新验证。

## 馆藏结构

```
分馆（division） → 书架（shelf） → 子馆（category） → 条目（post）
```

- **分馆**：计算机科学（12 个子馆）、中国文学（2 个子馆）
- **书架**：把若干子馆按主题聚成一组（如「系统与底层」= 操作系统 + 网络与协议 + 数据库）
- **子馆**：即原来的「分类」，`category` 字段
- **条目**：即原来的「文章」，`content/posts/<slug>.md`

三种查找方式：

| 入口 | 路由 | 说明 |
| --- | --- | --- |
| 分馆 | `/library/` → `/library/[division]/` → `/library/[division]/[category]/` | 按学科逐层进入 |
| 总索引 | `/catalog/` | 按标题首字拼音 A–Z 分组（`pinyin-pro`），可按分馆查看 |
| 阅读路径 | `/paths/` → `/paths/[slug]/` | 有序的条目清单，分阶段 |

> 路由用 `/catalog/` 而不是 `/index/`，因为 Next.js 的 `/index` 与路由目录约定冲突，构建时会报 `clientModules` 错误。

## 目录结构

```
ling-blog/
├── content/posts/          条目（Markdown + Front-matter）
├── content/sources/        原典结构、底本修订与异文记录
├── public/                 静态资源（search-index.json 由脚本生成）
├── scripts/
│   ├── build-content-index.mjs  构建期内容元数据与拼音索引
│   ├── build-search-meta.mjs    搜索元数据输出到 public
│   ├── build-pagefind.mjs       Pagefind 全文索引生成脚本
│   └── validate-paths.mjs       阅读路径引用校验
├── src/
│   ├── app/                页面（App Router）
│   │   ├── page.tsx              首页（分馆入口 + 阅读路径 + 新入藏）
│   │   ├── posts/[slug]/         条目详情（面包屑到分馆、别名、参见）
│   │   ├── library/              分馆总览 / [division] / [division]/[category]
│   │   ├── catalog/              总索引（拼音 A–Z）
│   │   ├── paths/                阅读路径列表 / [slug] 详情
│   │   ├── archive/              归档（新入藏）
│   │   ├── categories/           子馆（兼容旧路由）
│   │   ├── tags/                 标签云 / [tag] 详情
│   │   ├── about/                关于
│   │   ├── sitemap.ts / robots.ts
│   │   └── not-found.tsx         404
│   ├── components/
│   │   ├── Header.tsx            吸顶导航 + 搜索弹窗 + 主题切换
│   │   ├── Footer.tsx
│   │   ├── PostCard.tsx
│   │   ├── ArticleContent.tsx    正文 + 目录高亮 + 代码复制
│   │   └── Providers.tsx         Ant Design ConfigProvider + 亮/暗主题
│   ├── lib/
│   │   ├── posts.ts              Markdown 解析、条目/子馆/标签数据
│   │   ├── library.ts            分馆、书架、子馆、拼音索引分组
│   │   ├── paths.ts              阅读路径定义与解析
│   │   ├── pinyin.ts             标题首字拼音首字母
│   │   └── site.ts               站点信息与导航
│   └── styles/global.css         全局样式（亮/暗两套 CSS 变量）
├── next.config.mjs         output: 'export' 静态导出配置
└── package.json
```

## 新增一件馆藏

在 `content/posts/` 下新建 `your-slug.md`：

```markdown
---
title: 条目标题
slug: your-slug
date: 2026-12-26
description: 一句话摘要（用于列表与 SEO）
category: 网络与协议
tags: [Nginx, HTTP]
seeAlso: [tls-handshake, http-versions]
aliases: [反向代理]
---

## 一级小节

正文内容……
```

- 文件名即 slug；未收入书目的条目使用 `/posts/<slug>/`，收入书目的章节统一使用 `/books/<book>/<slug>/`，原 `/posts/<slug>/` 保留为 canonical 指向章节页的兼容别名。
- `category` 必须是 `src/lib/library.ts` 里 `SUBLIBRARIES` 已登记的 14 个子馆之一
- `seeAlso`：显式指定的参见条目 slug（最多 4 个）；留空则自动取同子馆的 4 篇
- `aliases`：别名，参与站内搜索
- `draft: true` 不会被打包、也不会进搜索索引
- 条目内 `##` / `###` 标题会自动生成目录锚点

## 原典与文学史导读

原典与文学史导读分层收录。`src/content/books/` 中的书目可用 `kind: 'source'` 标记为原典，阅读页以「篇」计；一般教材仍以「章」计。原典按作品原有次序独立成篇，保留正文、异文、底本与导读的边界。

当前已分层收录二十三部原典书目，原《中国古代文学史》《中国现当代文学》中的对应章节保留为导读并链接原典；其他原典仍在分批建设。这里的“部”按独立书目计，不表示中国文学原典已经全部收齐。

- **《诗经》**：风、雅、颂现存 **305 篇作品全文**。书目在 `src/content/books/shijing.ts`，逐篇正文在 `content/posts/shijing-001.md` 至 `shijing-305.md`。六篇笙诗有目无辞，单独记录在来源数据中，不伪造正文、不计入 305 篇。
- **《楚辞》**：按原书 **十七卷、65 篇**组织，书目在 `src/content/books/chuci.ts`，正文在 `content/posts/chuci-001.md` 至 `chuci-065.md`。《九歌》《九章》《七谏》《九怀》《九叹》《九思》拆为独立篇目；维基文库《七谏》页面的篇题与正文存在错位，本馆依《楚辞章句》和《东方大中集》重排七篇并保留校记。《离骚》按底本保留“曰黄昏以为期兮，羌中道而改路”两句存疑文字，另作说明。
- **《古诗十九首》**：依《昭明文选》卷二十九篇次收录 **19 首全文**，书目在 `src/content/books/gushi19.ts`，正文在 `content/posts/gushi19-001.md` 至 `gushi19-019.md`。
- **《曹子建集》**：依十卷本收录赋、诗、乐府与杂文，整理为 **218 个阅读单元**，书目在 `src/content/books/caozhi.ts`，正文在 `content/posts/caozhi-001.md` 至 `caozhi-218.md`。组诗分首，同题续作和异本另列；《赠白马王彪》原序与第一章同页。底本提要称二百十篇，与实际页面拆分口径不同；古集的残篇、误收和归属争议在书目与版本说明中保留。
- **《文心雕龙》**：依十卷篇次收录 **50 篇全文**，书目在 `src/content/books/wenxin.ts`，正文在 `content/posts/wenxin-001.md` 至 `wenxin-050.md`。正文与「赞曰」分开，《隐秀》的阙叶、补文归属提示和异文均按底本保留，不据整理后的全文宣称形成无争议定本。
- **《呐喊》**：按通行本收自序及 **14 篇小说**，书目在 `src/content/books/nahan.ts`，正文在 `content/posts/nahan-00.md` 至 `nahan-14.md`。不把初版《不周山》混入通行本；扫描展开文本与初刊来源逐篇标明。
- **《彷徨》**：收录 **11 篇小说全文**，书目在 `src/content/books/panghuang.ts`，正文在 `content/posts/panghuang-01.md` 至 `panghuang-11.md`。保留篇章标题和原落款；直接录入文本的校对边界明确标出。

- **《陶渊明集》**：采用《陶淵明集（四庫全書本）》八卷，整理为 **149 个阅读单元**，书目在 `src/content/books/taoyuanming.ts`，正文在 `content/posts/tao-001.md` 至 `tao-149.md`。组诗分首，总序独立保存，《桃花源记》与附诗分读。四库本删去疑伪《五孝传》《四八目》，本馆不称其为十卷足本；归属提示、古本评语和卷级夹注分开保存。
- **《朝花夕拾》**：依“小引＋十篇散文＋后记”收录 **12 个阅读单元**，书目在 `src/content/books/zhaohuaxishi.ts`，正文在 `content/posts/zhaohua-00.md` 至 `zhaohua-11.md`。底本异文另列，后记图版和来源页现代注释不混入正文，数字文本的核校边界逐篇标明。
- **《野草》**：依 1927 年集子收“题辞＋二十三篇”，共 **24 个阅读单元**，书目在 `src/content/books/yecao.ts`，正文在 `content/posts/yecao-00.md` 至 `yecao-23.md`。1931 年《〈野草〉英文译本序》作为相关文献单独记录，不计入这 24 个阅读单元。

- **《论语》**：依今本二十篇收录全文，书目在 `src/content/books/lunyu.ts`，正文在 `content/posts/lunyu-01.md` 至 `lunyu-20.md`。章次按底本锚点保存，一章可含多个自然段；目录另列的序说、全览与《知道》页不计入通行二十篇，现代研究注释不混入正文。
- **《孟子》**：依七篇十四卷收录全文，书目在 `src/content/books/mengzi.ts`，正文在 `content/posts/mengzi-01.md` 至 `mengzi-14.md`，保留对话的自然段、篇卷与固定修订。
- **《庄子》**：依通行郭象本篇次收录内篇七、外篇十五、杂篇十一，共 **33 篇全文**，书目在 `src/content/books/zhuangzi.ts`，正文在 `content/posts/zhuangzi-01.md` 至 `zhuangzi-33.md`。异文另列，不把外杂篇一概称作庄周亲著。

- **《山海经》**：保存郭璞序与 **十八经**，书目在 `src/content/books/shanhaijing.ts`，正文在 `content/posts/shanhai-00.md` 至 `shanhai-18.md`。经文内部次经标题保留，391 条夹注另列；底本图版与现代校案不混作经文。
- **《世说新语》**：保存刘应登、袁褧二序及 **六卷三十六门**，共 **1130 则正文**，书目在 `src/content/books/shishuo.ts`，正文在 `content/posts/shishuo-00.md` 至 `shishuo-36.md`。1602 条刘孝标注按则分离，不冒充刘义庆正文。
- **《搜神记》**：保存干宝序及 **今本二十卷**，书目在 `src/content/books/soushenji.ts`，正文在 `content/posts/soushen-00.md` 至 `soushen-20.md`。来源目录明确原书三十卷、今存二十卷，本馆不将今本称作原三十卷足本。

- **《唐诗三百首》**：保存蘅塘退士原序与固定目录实收 **320 首诗作**，书目在 `src/content/books/tangshi300.ts`，原序在 `content/posts/tangshi-000.md`，诗作在 `tangshi-001.md` 至 `tangshi-320.md`。按七体目录排列，题下小序、同题分首和底本异文分别保存；不据书名补写为恰好三百首，也不把选本称为唐代诗人全集。
- **《宋词三百首》**：依1924年朱孝臧辑本固定页实收 **283 首词作**，书目在 `src/content/books/songci300.ts`，正文在 `content/posts/songci-001.md` 至 `songci-283.md`。保留词牌、作者、题下小序、原行与分阕，不据书名补写为恰好三百首。
- **《千家诗》**：依王相通行四卷本固定卷页保存 **220 个题项、223 首诗作**，书目在 `src/content/books/qianjiashi.ts`，正文在 `content/posts/qjs-001.md` 至 `qjs-223.md`。《秋兴》四首分开阅读；卷三《绝句》消歧义转引和《有约》重定向缺文依固定目标页恢复并留记录。不是刘克庄《分门纂类唐宋时贤千家诗选》，不以“千家”虚称千首。

- **《朝野新声太平乐府》**：依四部丛刊景元刊本保存序、目录、姓氏、九卷与后序，共 **13 个卷页阅读单元、349 个固定扫描页**，书目在 `src/content/books/taiping-yuefu.ts`，正文在 `content/posts/taiping-01.md` 至 `taiping-13.md`。原目录只列曲牌／带过曲，不生成虚假逐曲作品数；346页为未校对转录，3页无正文，图像字与缺字模板保留记录，不能当作校勘定本。
- **《商市街》**：依固定目录收录萧红正文 **41 篇**，书目在 `src/content/books/shangshijie.ts`，正文在 `content/posts/shangshi-01.md` 至 `shangshi-41.md`。郎华（萧军）《读后记》仍受著作权保护，不混入本正文版，也不把本书称作1936年初版全部文字。
- **《郁达夫小说三篇》**：收《沉沦》《南迁》《银灰色的死》三篇独立原文，书目在 `src/content/books/yudafu-fiction.ts`，正文在 `content/posts/yudafu-01.md` 至 `yudafu-03.md`。三篇不冒充1921年《沉沦》初版全帙；《南迁》底本从“三”跳到“五”的结构如实保留，现代附译不混入正文。
- **《云游》**：依1932年7月新月书店初版扫描目录与连续转录，收徐志摩原创 **11 首、597 行、95 节**，书目在 `src/content/books/yunyou.ts`，正文在 `content/posts/yunyou-01.md` 至 `yunyou-11.md`。目录两篇历史译作和陆小曼序不计入原创正文；逐页固定修订与质量标记单独保存，不宣称逐字扫描校勘。

- `content/sources/shijing.json`、`chuci.json`、`gushi19.json`、`caozhi.json`、`wenxin.json`、`nahan.json`、`panghuang.json`、`taoyuanming.json`、`zhaohuaxishi.json`、`yecao.json`、`lunyu.json`、`mengzi.json`、`zhuangzi.json`、`shanhaijing.json`、`shishuo.json`、`soushenji.json`、`tangshi300.json`、`songci300.json`、`qianjiashi.json`、`taiping.json`、`shangshijie.json`、`yudafu-fiction.json`、`xuzhimo.json` 分别保存逐篇结构、传统汉字底本、异文、古注、来源修订地址和版本记录，是二十三部原典书目数字文本的维护依据。
- 古代与现当代公版正文以中文维基文库逐篇固定修订为底本；展示层为简体。简繁转换与跨来源差异比对不等于人工纸本校勘，不宣称逐字人工校勘。
- 古代作品及鲁迅、萧红、郁达夫、徐志摩本人作品原文在中国大陆截至2026年属于公有领域。数字文本录入与整理依中文维基文库使用条款，以 **CC BY-SA 4.0** 署名、相同方式共享；各篇保留固定修订链接。第三方的序言、译作、现代注释不因作品作者进入公版而自动进入公版，本馆分别排除或只保留来源元数据。
- 《呐喊》通行本为自序加十四篇小说；《彷徨》为十一篇小说。鲁迅数字底本的校对程度不一，《鸭的喜剧》采用初刊文本、《彷徨》未统一绑定扫描本，均如实标明，不以全文可读冒充逐字校勘。
- 正文排除后世解说和现代注释。受版权保护的其他现当代作品及现代校注、选本、扫描件不得因原典建设而整篇转载。

## 新增一条阅读路径

在 `src/lib/paths.ts` 的 `PATHS` 里追加一项：

```ts
{
  slug: 'my-path',
  title: '路径标题',
  subtitle: '一句话副标题',
  description: '这条路径怎么读、适合谁',
  level: '入门',            // 入门 | 进阶 | 专题
  division: 'computer',      // computer | literature
  stages: [
    { title: '阶段一', description: '这一阶段读什么', items: ['slug-a', 'slug-b'] },
  ],
}
```

- `items` 里填条目 slug；构建时校验全部引用，发现缺失、空阶段或重复路径会立即失败
- 路径详情页按阶段编号、按顺序给每个条目编号，并显示所属子馆与预计阅读时长

## 功能清单

- 极简阅读型视觉：亮/暗主题（首帧无闪烁），主色靛蓝 `#4f46e5`
- 首页：Hero + 分馆入口 + 阅读路径 + 新入藏 + 侧栏
- 条目页：面包屑到分馆、目录滚动高亮、代码块复制按钮、参见、上下篇
- 分馆：总览 / 分馆页（按书架分组）/ 子馆页（拼音 A–Z 分组）
- 总索引：按拼音首字母 A–Z 分组，可按分馆查看
- 阅读路径：12 条路径，分阶段有序排列
- 站内搜索：`Ctrl / ⌘ + K` 打开弹窗，匹配标题/别名/摘要/子馆/标签/正文
- SEO：每页静态 HTML、`title/description/keywords`、Open Graph、`sitemap.xml`、`robots.txt`
- 响应式：桌面 / 平板 / 手机三档，移动端导航折叠为抽屉

## 部署

产物是 `out/` 目录下的纯静态文件，可部署到任意静态托管：

- **Vercel**：导入仓库，Framework 选 Next.js 即可（已配置 `output: 'export'`）
- **GitHub Pages / Cloudflare Pages / Netlify**：发布目录填 `out`
- **自己的 VPS**：把 `out/` 丢给 Nginx 的 `root`

部署前设置环境变量，让 sitemap / robots 使用真实域名：

```bash
NEXT_PUBLIC_SITE_URL=https://your-domain.com npm run build
```

Nginx 参考配置：

```nginx
server {
    listen 80;
    server_name your-domain.com;
    root /var/www/ling-blog;
    index index.html;

    location / {
        try_files $uri $uri/ $uri/index.html /index.html;
    }
}
```

## 技术要点

- **静态导出 + SSG**：`output: 'export'`，每个页面在构建时预渲染为完整 HTML，可被搜索引擎收录
- **Ant Design 5**：通过 `ConfigProvider` 的 Design Token 统一主题（主色、圆角、字体），`@ant-design/nextjs-registry` 处理 SSR 样式抽取，避免首屏样式闪烁
- **Markdown 管线**：`unified` + `remark-parse` + `remark-gfm` + `remark-rehype` + `rehype-slug` + `rehype-autolink-headings` + `rehype-highlight`
- **拼音索引**：`pinyin-pro` 取标题首字首字母，A–Z 分组
- **内容零数据库**：新增条目只需丢一个 `.md` 文件
