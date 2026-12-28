import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { getAllBooks } from '@/lib/book-registry';
import { getChapterCount, bookUnit } from '@/lib/books';
import { getAllPosts } from '@/lib/posts';
import BookCover from '@/components/BookCover';

export const metadata: Metadata = pageMetadata({
  title: '书目',
  description: '按学科组织的完整书籍：每本有前言、分部章节与参考文献。',
  path: '/books/',
});

export default function BooksPage() {
  const books = getAllBooks();
  const posts = getAllPosts();

  return (
    <div className="container">
      <header className="page-head">
        <h1>书目</h1>
        <p>
          这里的单位是「书」，不是文章。原典按作品的篇、卷、回完整编排，
          文学史与教材按章节组织导读；二者相互链接，但不相互替代。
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
              <BookCover book={b} />
              <div className="book-card-body">
                <h2 className="book-card-title">{b.title}</h2>
                <p className="book-card-sub">{b.subtitle}</p>
                <div className="book-card-meta">
                  {b.parts.length} 部 · {getChapterCount(b)} {bookUnit(b)} · 约 {minutes} 分钟
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
