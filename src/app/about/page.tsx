import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { getStats } from '@/lib/posts';
import { DIVISIONS } from '@/lib/library';
import { PATHS } from '@/lib/paths';

export const metadata: Metadata = pageMetadata({
  title: '关于',
  description: '关于「凌 · 图书馆」：一座按学科组织的个人图书馆',
  path: '/about/',
});

export default function AboutPage() {
  const stats = getStats();

  return (
    <div className="container collection-page">
      <header className="page-head">
        <h1>关于</h1>
        <p>一座按学科组织的个人图书馆。</p>
      </header>

      <div className="prose-narrow">
        <p className="about-lead">
          「凌」是一座个人图书馆：把计算机科学与文学的知识按学科整理成可以查阅、可以顺着读的条目。
          每一条目都尽量做到三件事：<strong>讲清楚原理</strong>、<strong>给出可复现的例子</strong>、<strong>注明参考来源</strong>。
        </p>

        <h2>馆藏结构</h2>
        <p>
          全部馆藏分为 {DIVISIONS.length} 个分馆、{stats.categories} 个子馆，共 {stats.posts} 件条目。
          每件条目都有一个子馆归属，可以通过三种方式找到它：
        </p>
        <ul>
          <li>
            <Link href="/library/">分馆</Link>：按「分馆 → 书架 → 子馆」逐层进入，适合系统浏览；
          </li>
          <li>
            <Link href="/catalog/">总索引</Link>：按标题首字拼音 A–Z 排列，适合知道要找什么的时候直接查；
          </li>
          <li>
            <Link href="/paths/">阅读路径</Link>：{PATHS.length} 条按主题编排的路线，适合从头系统读一遍。
          </li>
        </ul>

        <h2>这个站点有什么</h2>
        <div className="about-card-grid">
          <div className="about-card">
            <h3>{stats.posts} 件馆藏</h3>
            <p>覆盖 {stats.categories} 个子馆、{stats.tags} 个标签。</p>
          </div>
          <div className="about-card">
            <h3>三种查找方式</h3>
            <p>分馆、总索引与阅读路径，另有站内搜索（Ctrl / ⌘ + K）。</p>
          </div>
          <div className="about-card">
            <h3>可查证</h3>
            <p>每篇文末列出参考资料，方便追溯与延伸阅读。</p>
          </div>
        </div>

        <h2>技术实现</h2>
        <p>
          本站使用 <strong>Next.js（App Router）</strong> 构建并静态导出，组件体系基于{' '}
          <strong>Ant Design 5</strong>，条目以 Markdown 文件维护，支持亮/暗两套主题、
          标签、归档、分馆、索引、阅读路径与站内搜索。
        </p>

        <h2>内容原则</h2>
        <ul>
          <li>不搬运受版权保护的全文，公开资料经整理后用原创语言重写；</li>
          <li>涉及具体结论时尽量给出依据或参考资料；</li>
          <li>示例代码以可运行为目标，保持最小化。</li>
          <li>内容由 AI 辅助整理，涉及版本号、参数等时效性信息以官方文档为准。</li>
        </ul>
      </div>
    </div>
  );
}
