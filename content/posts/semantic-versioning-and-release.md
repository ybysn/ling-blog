---
title: 语义化版本与发布流程
slug: semantic-versioning-and-release
date: 2026-10-26
description: 拆解 SemVer 的版本号约定与适用范围，说明发布流水线如何自动化，以及预发布、破坏性变更和版本漂移的常见坑。
category: 工程实践
tags: [版本管理, 发布, SemVer]
---

发布一个 1.0.1 还是 2.0.0，评审会上常常争不出结果，因为争的其实是「这次改动算不算破坏了别人」。版本号一旦被当作对外承诺，判断升级是否安全就不再需要翻变更日志。这篇从 SemVer 的三段约定讲起，说到依赖范围表达式的差别、发布流水线怎么自动化、预发布版本如何排序、破坏性变更该怎样发，以及 0.y.z 阶段和版本漂移这些现实里的例外。

## 版本号是一种契约

语义化版本（Semantic Versioning，SemVer）规定版本号形如 `MAJOR.MINOR.PATCH`，三个数字各有承诺：

| 位 | 何时递增 | 对使用者的含义 |
|---|---|---|
| MAJOR | 出现不兼容的接口变更 | 升级需要改代码 |
| MINOR | 新增向后兼容的功能 | 可以放心升级 |
| PATCH | 向后兼容的缺陷修复 | 可以放心升级 |

它的价值不在于编号美观，而在于把「升级是否安全」这件事从阅读变更日志变成一次字符串比较。依赖解析器据此自动挑选版本范围，人也可以据此判断风险。

理解 SemVer 的关键是：**它描述的是公共 API 的变化，而不是代码的变化量**。删掉一个从未被调用的私有函数，如果它在 `exports` 之外，就是 PATCH；重构一千行但外部行为不变，也是 PATCH；而把一个必填参数改成可选、或让某个原本返回 200 的接口开始返回 404，即使只有一行代码，也是 MAJOR。`0.y.z` 阶段是例外，规范允许此时任何版本都可能破坏兼容，这也是很多团队尽早发布 1.0 的原因。

> SemVer 只在「使用者能清楚判断公共 API 边界」的前提下成立。如果对外暴露的是数据库表结构、消息格式或命令行输出，这些也算公共 API，需要一并纳入版本判断。

## 版本范围与依赖解析

包管理器用范围表达式选择版本，写法看起来简单，语义差别很大：

```bash
# 精确版本：只有 1.4.2 满足
npm install lodash@1.4.2

# 脱字符：允许不改变最左非零位，即 >=1.4.2 <2.0.0
npm install lodash@^1.4.2

# 波浪号：只允许 PATCH 变动，即 >=1.4.2 <1.5.0
npm install lodash@~1.4.2

# 查询满足范围的最高版本，不做安装
npm view lodash@^1.4.2 version --json

# 检查过时依赖与已知漏洞
npm outdated
npm audit --omit=dev
```

`^` 是 npm 生态的默认，它把 MINOR 的兼容性承诺完全托付给上游。这在实践中经常出问题：上游误把一个破坏性变更标成 MINOR，下游在无人改动的情况下 CI 突然失败。因此对核心依赖（框架、ORM、构建工具）建议锁到 `~` 甚至精确版本，对边缘小库用 `^` 即可。

> 依赖范围写宽，是把升级风险转移给未来的某次构建；写窄，是把安全补丁的跟进成本留给现在。两种选择都可以，但必须有意识，而不是沿用默认值。

## 预发布版本与优先级

预发布版本写成 `1.0.0-alpha.1`、`1.0.0-rc.2` 的形式。规范规定：预发布版本的优先级低于对应的正式版本，同主版本号的预发布按标识符逐段比较，数字段按数值比较、字母段按字典序比较。

这带来一个容易踩的坑：`1.0.0-alpha.1 < 1.0.0-alpha.2 < 1.0.0-beta.1 < 1.0.0`。如果范围写 `^1.0.0-alpha.1`，解析器**不会**选中 `1.1.0-alpha.1`——因为 SemVer 规定含预发布标识的版本只在同一 `MAJOR.MINOR.PATCH` 内参与匹配。发布 `next` 标签的包想被自动升级，要么显式安装 `@next`，要么把版本推进到新的正式号。

标签（dist-tag）是与版本号正交的另一套机制。`latest` 是默认标签，`npm publish` 不带参数就写它；预发布应该用 `--tag next`，否则用户一次 `npm install your-pkg` 就装到了半成品：

```bash
# 发预发布版本，不污染 latest
npm version prerelease --preid=rc
npm publish --tag next

# 提升为正式版并写 latest
npm version minor
npm publish --tag latest

# 查看标签与版本对应关系
npm dist-tag ls your-pkg
```

## 发布流水线的设计

手工发版的问题是步骤多、顺序依赖强、容易漏掉某一步。可重复的发布流程一般包含以下环节：

1. **确定版本**：从变更记录（changeset、commit 类型或人工指定）推导出下一个版本号，避免「凭感觉定 1.2.7」。
2. **生成变更日志**：按 MAJOR / MINOR / PATCH 分组，列出破坏性变更与迁移指引。
3. **构建与校验**：从干净环境构建，跑测试与类型检查，检查打包产物是否包含预期文件。
4. **发布**：先发预发布并验证，再提升为正式版。
5. **留痕**：打 tag、生成发布说明、归档产物与校验和。

用 GitHub Actions 描述其中一段，关键是使用 OIDC 而非长期令牌：

```yaml
name: release
on:
  push:
    tags: ["v*"]

permissions:
  contents: write
  id-token: write

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          registry-url: https://registry.npmjs.org
      - run: npm ci
      - run: npm test
      - run: npm publish --provenance --access public
        env:
          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
      - run: gh release create "${GITHUB_REF_NAME}" --generate-notes
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

`--provenance` 会附带一份构建来源声明，把发布产物与具体提交、CI 环境绑定，这是供应链安全里成本最低的一环。注意 `npm ci` 而非 `npm install`：前者严格按锁文件安装，不会在发布瞬间引入新版本。

## 破坏性变更怎么发

MAJOR 版本意味着使用者必须动手。把成本降到最低有几种成熟做法：

| 做法 | 说明 | 成本 |
|---|---|---|
| 弃用期 | 旧接口先标记 deprecated 并告警，下个 MAJOR 再删除 | 低，需要时间窗口 |
| 并行新旧接口 | 新旧 API 同时存在，内部转发 | 中，需要维护两套实现 |
| 适配层 | 提供兼容包，把旧调用翻译到新实现 | 中，适合跨大版本 |
| 直接破坏 | 发新版，写迁移指南 | 低实现成本，高使用方成本 |

无论选哪种，都要在变更日志顶部明确写出「什么变了、为什么、怎么改」，并给出前后代码对照。仅有「升级依赖」这一句的发布说明，等于把排查工作全部外包给使用者。

版本号还有一个工程上的用途：**可追溯性**。发布产物里应当能回查对应的提交。常见做法是构建时注入 `git describe --tags --always --dirty` 的结果，或在产物中写入 `version`、`commit`、`builtAt` 三个字段，线上报错时能立刻定位到版本。这一步在很多团队里是缺失的，出故障时只能靠「大概是昨天发的那次」来猜。

## 常见坑

**版本号被手动改动但没发布。** 有人直接改 `package.json` 的 `version` 而不打 tag，导致 registry 上的版本与仓库标签不一致。应当只允许通过 `npm version` 或发布工具修改版本号，并在 CI 中校验 tag 与 `package.json` 一致。

**锁文件没有提交。** 发布时 CI 用 `npm install` 拉到了新的 PATCH 版本，产物与本地不一致。锁文件必须进版本库，CI 用 `npm ci`。

**破坏性变更藏在 MINOR 里。** 典型场景是依赖升级顺带提升了最低 Node 版本，或把默认导出改成了命名导出。解决办法是把「支持的运行时版本」写进 `engines` 字段，并在 CI 矩阵中覆盖最低支持版本。

**变更日志靠人写。** 依赖人工维护的 CHANGELOG 迟早过期。使用工具从提交记录或 changeset 文件自动生成，把「写变更日志」变成提交时就完成的动作。

## 参考资料

- Semantic Versioning 2.0.0 规范，semver.org
- npm Docs：About semantic versioning
- npm Docs：npm dist-tag
- GitHub Docs：About provenance attestations
