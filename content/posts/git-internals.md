---
title: Git 内部模型：对象、引用与分支，其实没有那么玄
slug: git-internals
date: 2026-11-20
description: 为什么 Git 叫「内容寻址的文件系统」？blob、tree、commit、tag 四种对象如何组成历史？分支和 HEAD 到底是什么？理解这些之后，reset、rebase、cherry-pick 就不再靠背。
category: 工程实践
tags: [Git, 版本控制, 开发工具]
---

reset、rebase、cherry-pick 这三个命令之所以让人记不住，是因为只背用法而没看清底下的模型。Git 其实是一个以内容哈希为键的键值存储，只有 blob、tree、commit、tag 四种对象，分支和 HEAD 不过是指针。这篇把历史如何串起来、reflog 这张安全网在哪、三个区域怎么划分讲清楚，之后再谈撤销与合并的取舍就有依据了。

## Git 的本质：一个键值存储

Git 把一切都存成**对象**，每个对象都有一个由内容计算出的 SHA-1（新版本支持 SHA-256）哈希作为键。对象不可变，改了内容就是新对象。

四种对象：

| 对象 | 存什么 | 举例 |
|---|---|---|
| blob | 文件内容（不含文件名） | 某个版本的 `README.md` 内容 |
| tree | 目录：文件名 → 对象哈希 | 一个目录快照 |
| commit | 提交：根 tree + 父 commit + 作者 + 说明 | 一次提交记录 |
| tag | 指向某个对象的带注释标记 | `v1.0.0` |

查看对象：

```bash
git cat-file -t HEAD     # 类型：commit
git cat-file -p HEAD     # 内容：tree、parent、author、message
git rev-parse HEAD       # 哈希
```

「内容寻址」这个词的分量值得展开。哈希不是随机 ID，而是对象内容的 SHA-1：`blob <长度>\0<内容>` 再取哈希。这带来三个直接后果：一是**天然去重**，两个文件内容完全相同就只存一份，不管它们叫 `a.js` 还是 `b.js`；二是**免费校验**，传输或存储过程中任何一位被改动，哈希都会变，`git fsck` 就是靠这个查完整性；三是**不可变**，内容变了哈希就变，所以「修改」在 Git 里其实是「新建一个对象」。

文件名为什么不放进 blob 里？因为两个文件内容相同、名字不同，共用同一个 blob 才省空间。名字属于目录结构，放在 tree 里。这个设计也是 Git 能秒级建分支、秒级切换的根本原因——切分支只是改一个指针，不需要复制文件。

再看 tree 对象长什么样，用 `git cat-file -p` 看一个目录：

```bash
git cat-file -p HEAD^{tree}
```

输出类似：

```
100644 blob 8c1a2f0e...  README.md
040000 tree 3b7d9e11...  src
100755 blob a9f0c2d3...  build.sh
```

每行三列：**权限模式 + 对象类型 + 对象哈希 + 名字**。模式只有几种：`100644` 普通文件、`100755` 可执行文件、`040000` 目录、`120000` 符号链接。注意 `040000` 是目录——tree 里存的不是文件列表，而是「名字到对象」的映射，子目录就是指向另一个 tree。

## 提交如何串成历史

```
commit C3 ──▶ tree T3 ──▶ blob ...
   │
   ▼ parent
commit C2 ──▶ tree T2
   │
   ▼ parent
commit C1 ──▶ tree T1
```

每个 commit 记录父提交的哈希，于是提交之间形成一条有向无环图。分支本质上只是**指向某个 commit 的轻量指针**：

```bash
cat .git/refs/heads/main    # 内容就是某个 commit 的哈希
```

`HEAD` 则是一个指向当前分支的指针（`ref: refs/heads/main`）。

理解了这点，就明白：

- **创建分支** = 写一个指针文件，几乎零成本；
- **切换分支** = 把 HEAD 指过去，再把工作区更新成该 commit 的快照；
- **提交** = 新建 commit 对象，并把当前分支指针往前移。

一个 commit 对象的具体内容：

```bash
git cat-file -p HEAD
```

```
tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904
parent 9f2c1a7e...
author Ling <ling@example.com> 1735689600 +0800
committer Ling <ling@example.com> 1735689600 +0800

commit message here
```

`author` 和 `committer` 是分开的两个字段：`author` 是写代码的人，`committer` 是最后执行提交动作的人。rebase 会保留 `author`、更新 `committer`，这就是为什么 rebase 之后 `git log` 显示的日期变了，但「作者」还是你。多个 `parent` 行则表示这是一个合并提交。

顺带解释 `HEAD` 的两种状态：正常时它存的是 `ref: refs/heads/main`（指向分支），称为「在分支上」；`git checkout <commit-hash>` 时它存的是直接的哈希，称为 **detached HEAD（游离 HEAD）**。游离状态下提交不会移动任何分支指针，切走之后那些提交就成了悬空对象，只能靠 `git reflog` 找回。

## 引用与 reflog：安全网在哪

`.git/refs/` 下就是所有引用：`heads/` 放本地分支，`remotes/` 放远端跟踪分支，`tags/` 放标签。`packed-refs` 文件里是打包过的引用（`git pack-refs` 会压缩它们）。

| 引用 | 指向 | 移动方式 |
|---|---|---|
| `refs/heads/main` | 本地分支最新 commit | `git commit`、`reset`、`merge`、`rebase` |
| `refs/remotes/origin/main` | 上次 fetch 时远端的 commit | 只能由 `fetch` / `push` 更新 |
| `refs/tags/v1.0.0` | 某个 commit（轻量标签） | 一般不动 |
| `HEAD` | 当前分支或某个 commit | `checkout`、`switch` |
| `ORIG_HEAD` | 危险操作前的 HEAD | 供 `reset --hard ORIG_HEAD` 回滚 |
| `FETCH_HEAD` | 最近一次 fetch 的结果 | `fetch` |

reflog 是另一个必须知道的东西——它记录了 HEAD 和每个分支指针的每一次移动：

```bash
git reflog
git reflog show main
```

`reset --hard` 把提交「弄丢」了并不可怕：只要对象还在（默认 90 天内会被 `gc` 清掉），`git reflog` 里能找到那个哈希，`git reset --hard <hash>` 就能回来。这也是为什么「误删分支」几乎总是可以救——分支只是指针，删指针不删对象。

## 三个区域

```
工作区 (Working Directory) ──git add──▶ 暂存区 (Index) ──git commit──▶ 仓库 (.git)
```

- **暂存区**是一份记录「下次提交要包含什么」的索引文件，`git diff --staged` 看的就是它和最后一次提交的差异。
- `git status` 同时对比这三者，所以能告诉你文件是已修改未暂存、已暂存待提交还是未跟踪。

暂存区的实现是 `.git/index`，一个二进制文件，里面存的是「路径 → blob 哈希 + 权限 + 时间戳」的列表。理解它是「一份快照的目录」而不是「一个 diff」，就能明白 `git add -p` 为什么有用：它让你把一个文件的改动拆成几块，分别进暂存区，暂存区里放的是那一部分内容对应的 blob 对象。

用 `git diff` 的三个变体看不同区之间的差异：

```bash
git diff              # 工作区 vs 暂存区
git diff --staged     # 暂存区 vs 最后一次提交
git diff HEAD         # 工作区 vs 最后一次提交
```

## 三个「撤销」命令的区别

`reset --soft` 只移动分支指针，改动留在暂存区：

```bash
git reset --soft HEAD~1
```

`reset --mixed`（默认）移动指针，改动留在工作区：

```bash
git reset HEAD~1
```

`reset --hard` 移动指针，同时丢弃暂存区和工作区改动，是危险操作：

```bash
git reset --hard HEAD~1
```

`revert` 新建一个反向提交，不改写历史，适合已推送的分支：

```bash
git revert <commit>
```

`reset` 是**改写历史**（移动指针），`revert` 是**追加历史**。已经推到共享远端的分支，用 `revert` 更安全。

从对象层面看这三个模式的区别很清楚：`--soft` 只改 `refs/heads/main` 这个文件；`--mixed` 额外把 index 重置成新 HEAD 的 tree；`--hard` 再把工作区文件也覆盖成那个 tree。所以被 `--hard` 覆盖掉的、且从未 `git add` 过的工作区改动，在对象库里没有对应 blob，**真的找不回来**——这一点和「提交丢了能找回」完全不同。

| 命令 | 改 HEAD/分支指针 | 改暂存区 | 改工作区 | 适用场景 |
|---|---|---|---|---|
| `reset --soft` | 是 | 否 | 否 | 提交信息写错，想重新提交 |
| `reset --mixed` | 是 | 是 | 否 | 想把改动重新分块暂存 |
| `reset --hard` | 是 | 是 | 是 | 彻底丢弃，慎用 |
| `revert` | 否（新增提交） | 否 | 否 | 已推送的提交要撤销 |
| `restore` | 否 | 可选 | 可选 | 只想还原文件内容 |

## rebase 和 merge 的取舍

- **merge**：保留分叉，生成一个合并提交，历史真实但略乱。
- **rebase**：把当前分支的提交逐个「搬」到目标分支最新提交之后，历史线性、干净，但**改写了提交哈希**。

原则：**只对尚未推送的本地提交 rebase**；共享分支用 merge。

rebase 的机制其实是「重放」：对每个待搬的提交，先算出它相对原父提交的 diff，再把这个 diff 应用到新基底上，生成一个新 commit。因为父提交变了，新 commit 的内容（含 parent 字段）不同，哈希必然不同。这就是为什么别人如果基于你的旧提交做了工作，你 rebase 再强推会让他的历史「分叉」。

顺带记住几个实用的辅助命令：

```bash
git rebase --continue     # 解决冲突后继续
git rebase --abort        # 放弃整个 rebase，回到开始前
git cherry-pick <commit>  # 只搬一个提交（本质是 rebase 的单步版）
git merge --no-ff         # 即使能快进也生成合并提交，保留分支痕迹
git merge --squash        # 把分支所有提交压成一个未提交的变更
```

`--no-ff` 的价值在于让 `git log` 保留「这里曾经有一个功能分支」这一事实，配合 `--first-parent` 看主干历史会非常干净；`--squash` 则适合「分支里几十个 wip 提交，只想留一条」的场景，但它不会记录父子关系，`git branch --merged` 也就认不出来。

## 几个常用小工具

```bash
git reflog              # 查看 HEAD 的移动历史，误删分支也能找回
git fsck --lost-found   # 找回悬空对象
git bisect start        # 二分查找引入 bug 的提交
git stash push -m 'wip' # 临时保存工作区
git log --oneline --graph --all  # 图形化查看提交图
```

再补几条定位历史时的高频用法：

```bash
git log -S 'keyword' --oneline        # 找哪次提交引入/删除了这个字符串
git log -L 10,20:src/app.js           # 看某几行的完整演变历史
git blame -L 10,20 src/app.js         # 逐行定位最后一次修改者
git rev-list --count HEAD             # 数一下总共有多少提交
git count-objects -vH                 # 看对象库有多大、有没有打包
```

`git log -S`（俗称 pickaxe）是排查「这行代码什么时候没的」最快的手段，比翻 diff 高效得多。`git count-objects -vH` 能看出 `.git` 目录膨胀的原因——如果 `count` 很大、`size-pack` 也很大，说明历史里存了大文件，得用 `git filter-repo` 清理。

## 参考资料

- Pro Git（第 2 版）· Git Internals 章节
- git 官方文档：gitrevisions、git-cat-file、git-reset
- git 官方文档：git-reflog、git-bisect
