import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { getAllBooks } from '@/lib/book-registry';
import { getChapterCount, bookUnit } from '@/lib/books';
import type { Book } from '@/lib/books';
import { getAllPosts } from '@/lib/posts';
import BookCover from '@/components/BookCover';

export const metadata: Metadata = pageMetadata({
  title: '书目',
  description: '按学科组织的完整书籍：每本有前言、分部章节与参考文献。',
  path: '/books/',
});

/* 分组定义 */
interface BookGroup {
  key: string;
  label: string;
  match: (book: Book) => boolean;
}

const BOOK_GROUPS: BookGroup[] = [
  {
    key: 'computer',
    label: '计算机',
    match: (b) => {
      const cat = b.category;
      return ['计算机基础', '数据结构与算法', '操作系统', '网络与协议', '数据库', '编程语言', '前端开发', '系统设计', '云原生', '信息安全', 'AI 工程', '工程实践'].includes(cat);
    },
  },
  {
    key: 'classical',
    label: '古典文学',
    match: (b) => b.category === '中国古典文学',
  },
  {
    key: 'modern',
    label: '现当代文学',
    match: (b) => b.category === '中国现当代文学',
  },
];

function BookCard({ book: b, posts }: { book: Book; posts: ReturnType<typeof getAllPosts> }) {
  const chapters = b.parts.flatMap((p) => p.chapters);
  const words = chapters.reduce((sum, c) => {
    const p = posts.find((x) => x.slug === c.slug);
    return sum + (p?.wordCount ?? 0);
  }, 0);
  const minutes = Math.max(1, Math.round(words / 400));
  return (
    <Link key={b.slug} href={`/books/${b.slug}/`} className="book-card">
      <BookCover book={b} />
      <div className="book-card-body">
        <h2 className="book-card-title">
          {b.title}
          {b.status === 'wip' && <span className="book-wip-badge">建设中</span>}
        </h2>
        <p className="book-card-sub">{b.subtitle}</p>
        <div className="book-card-meta">
          {b.parts.length} 部 · {getChapterCount(b)} {bookUnit(b)} · 约 {minutes} 分钟
        </div>
      </div>
    </Link>
  );
}

export default function BooksPage() {
  const books = getAllBooks();
  const posts = getAllPosts();

  // 按分组整理书籍，文学史排在对应分组开头
  const grouped = BOOK_GROUPS.map((group) => {
    const matched = books.filter(group.match);
    // 文学史排在开头
    const historySlugs = ['chinese-classical-literature', 'chinese-modern-literature'];
    const history = matched.filter((b) => historySlugs.includes(b.slug));
    const rest = matched.filter((b) => !historySlugs.includes(b.slug));
    return { ...group, books: [...history, ...rest] };
  }).filter((g) => g.books.length > 0);

  return (
    <div className="container">
      <header className="page-head">
        <h1>书目</h1>
        <p>
          这里的单位是「书」，不是文章。原典按作品的篇、卷、回完整编排，
          文学史与教材按章节组织导读；二者相互链接，但不相互替代。
        </p>
      </header>

      {grouped.map((group) => (
        <section key={group.key} className="book-group">
          <h2 className="book-group-title">{group.label}<span className="book-group-count">{group.books.length}</span></h2>
          <div className="book-shelf">
            {group.books.map((b) => (
              <BookCard key={b.slug} book={b} posts={posts} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
