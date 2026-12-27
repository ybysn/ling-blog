import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { taxonomySlug } from '@/lib/taxonomy';
import { getAllCategories } from '@/lib/posts';

export const metadata: Metadata = {
  ...pageMetadata({
    title: '分类',
    description: '按主题分类浏览全部文章',
    path: '/categories/',
  }),
  robots: { index: false, follow: true },
};

const DESCRIPTIONS: Record<string, string> = {
  网络与协议: 'HTTP、TCP/IP、DNS、TLS、路由与代理的原理与排查笔记。',
  操作系统: '进程、线程、内存、文件系统、并发与 Linux 内核机制。',
  数据库: 'MySQL 索引与事务、Redis、关系代数与查询优化。',
  数据结构与算法: '排序、图论、树、字符串、动态规划与算法导论专题。',
  计算机基础: '计算机组成、编译原理与数值表示。',
  工程实践: 'Git、Docker、正则、测试、API 设计与代码评审。',
  前端开发: '浏览器渲染、事件循环、React、CSS 布局与 TypeScript。',
  编程语言: 'Python、Java、Go 与 JavaScript 的语言机制与运行时。',
  系统设计: '缓存、限流、消息队列、分布式锁与一致性模型。',
  信息安全: 'XSS、CSRF、SQL 注入、密码存储与 OAuth。',
  云原生: 'Kubernetes、CI/CD、可观测性与十二要素应用。',
  'AI 工程': 'RAG、Prompt 工程、工具调用与向量检索。',
  中国古典文学: '诗经、楚辞、唐诗、宋词、元曲与明清小说的导读笔记。',
  中国现当代文学: '鲁迅、沈从文、张爱玲、汪曾祺、朦胧诗与先锋小说。',
};

export default function CategoriesPage() {
  const categories = getAllCategories();

  return (
    <div className="container collection-page">
      <header className="page-head">
        <h1>分类</h1>
        <p>共 {categories.length} 个主题，点击进入查看该主题下的全部文章。</p>
      </header>

      <div className="tax-grid">
        {categories.map((c) => (
          <Link key={c.name} href={`/categories/${taxonomySlug(c.name)}/`} className="tax-card">
            <div className="tax-card-name">
              <span>{c.name}</span>
              <span className="tax-card-count">{c.count} 件</span>
            </div>
            <div className="tax-card-desc">{DESCRIPTIONS[c.name] ?? '该主题下的全部笔记。'}</div>
            <div className="tax-card-recent">
              最近：{c.posts.slice(0, 3).map((p) => p.title).join(' / ')}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
