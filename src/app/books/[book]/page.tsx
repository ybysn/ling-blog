import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getAllBooks, getBookBySlug } from '@/lib/book-registry';
import { flattenChapters, getChapterCount } from '@/lib/books';
import { getAllPosts } from '@/lib/posts';
import { getDivisionOfCategory } from '@/lib/library';

export function generateStaticParams() {
  return getAllBooks().map((b) => ({ book: b.slug }));
}

export const dynamicParams = false;

export function generateMetadata({ params }: { params: { book: string } }): Metadata {
  const b = getBookBySlug(params.book);
  if (!b) return {};
  return { title: b.title, description: b.subtitle };
}

export default function BookCoverPage({ params }: { params: { book: string } }) {
  const book = getBookBySlug(params.book);
  if (!book) notFound();

  const posts = getAllPosts();
  const all = flattenChapters(book);
  const words = all.reduce((sum, c) => {
    const p = posts.find((x) => x.slug === c.slug);
    return sum + (p?.wordCount ?? 0);
  }, 0);
  const minutes = Math.max(1, Math.round(words / 400));
  const division = getDivisionOfCategory(book.category);
  const first = all[0];

  return (
    <div className="container book-cover">
      <nav className="crumb" aria-label="位置">
        <Link href="/">首页</Link>
        <span>/</span>
        <Link href="/books/">书目</Link>
        <span>/</span>
        <span>{book.title}</span>
      </nav>

      <header className="book-hero">
        <div className="book-hero-spine">
          <span className="book-hero-spine-title">{book.title}</span>
          <span className="book-hero-spine-sub">凌 · 图书馆</span>
        </div>
        <div className="book-hero-info">
          <h1>{book.title}</h1>
          <p className="book-hero-sub">{book.subtitle}</p>
          <div className="book-hero-meta">
            {book.parts.length} 部 · {getChapterCount(book)} 章 · 约 {words.toLocaleString()} 字 · 通读约{' '}
            {Math.round(minutes / 60)} 小时
          </div>
          <div className="book-hero-meta">
            <Link href={`/library/${division?.id ?? 'computer'}/${encodeURIComponent(book.category)}/`}>
              所属书架：{book.category}
            </Link>
          </div>
          {first && (
            <Link href={`/books/${book.slug}/${first.slug}/`} className="book-start-btn">
              从第 1 章开始读 →
            </Link>
          )}
        </div>
      </header>

      <section className="book-section">
        <h2>前言</h2>
        {book.preface.map((p, i) => (
          <p key={i} className="book-preface-p">
            {p}
          </p>
        ))}
        <p className="book-audience">{book.audience}</p>
      </section>

      <section className="book-section">
        <h2>目录</h2>
        <div className="book-toc">
          {book.parts.map((part, pi) => {
            const startIdx = book.parts.slice(0, pi).reduce((s, p) => s + p.chapters.length, 0);
            return (
              <div key={part.title} className="book-part">
                <div className="book-part-head">
                  <h3>{part.title}</h3>
                  {part.subtitle && <span className="book-part-sub">{part.subtitle}</span>}
                </div>
                <ol className="book-chapter-list">
                  {part.chapters.map((ch, ci) => {
                    const n = startIdx + ci + 1;
                    const p = posts.find((x) => x.slug === ch.slug);
                    return (
                      <li key={ch.slug}>
                        <Link href={`/books/${book.slug}/${ch.slug}/`} className="book-chapter-link">
                          <span className="book-chapter-no">第 {n} 章</span>
                          <span className="book-chapter-title">{ch.title ?? p?.title ?? ch.slug}</span>
                          {p && <span className="book-chapter-time">{p.readingTime} 分钟</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              </div>
            );
          })}
        </div>
      </section>

      <section className="book-section">
        <h2>参考文献</h2>
        <ul className="book-ref-list">
          {book.references.map((r, i) => (
            <li key={i}>
              <span className="book-ref-idx">[{i + 1}]</span>
              <span className="book-ref-title">{r.title}</span>
              {r.author && <span className="book-ref-author">{r.author}</span>}
              {r.note && <span className="book-ref-note">{r.note}</span>}
            </li>
          ))}
        </ul>
        <p className="book-ref-disclaimer">
          本书各章为本馆原创内容，章节框架参照上述公开出版物与课程；引用与结论以原始文献为准。
        </p>
      </section>
    </div>
  );
}
