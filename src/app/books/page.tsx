import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getAllBooks } from '@/lib/book-registry';
import { getChapterCount } from '@/lib/books';
import { getAllPosts } from '@/lib/posts';

export const metadata: Metadata = {
  title: '书目',
  description: '按学科组织的完整书籍：每本有前言、分部章节与参考文献。',
};

export default function BooksPage() {
  const books = getAllBooks();
  const posts = getAllPosts();

  return (
    <div className="container">
      <header className="page-head">
        <h1>书目</h1>
        <p>
          这里的单位是「书」，不是文章。每本书有自己的前言、分部、章节顺序与参考文献，
          可以像一本真正的教材那样从头读到尾。
        </p>
      </header>

      <div className="book-shelf">
        {books.map((b) => {
          const chapters = b.parts.flatMap((p) => p.chapters);
          const words = chapters.reduce((sum, c) => {
            const p = posts.find((x) => x.slug === c.slug);
            return sum + (p?.wordCount ?? 0);
          }, 0);
          const minutes = Math.max(1, Math.round(words / 400));
          return (
            <Link key={b.slug} href={`/books/${b.slug}/`} className="book-card">
              <div className="book-spine">
                <span className="book-spine-title">{b.title}</span>
                <span className="book-spine-sub">凌 · 图书馆</span>
              </div>
              <div className="book-card-body">
                <h2 className="book-card-title">{b.title}</h2>
                <p className="book-card-sub">{b.subtitle}</p>
                <div className="book-card-meta">
                  {b.parts.length} 部 · {getChapterCount(b)} 章 · 约 {minutes} 分钟
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
