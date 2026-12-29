import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { getAllBooks, getBookBySlug } from '@/lib/book-registry';
import { getChapterCount, bookUnit } from '@/lib/books';
import { getBookSections } from '@/lib/book-content';
import { getAllPosts } from '@/lib/posts';
import { getDivisionOfCategory } from '@/lib/library';
import BookCover from '@/components/BookCover';

export function generateStaticParams() {
  return getAllBooks().map((b) => ({ book: b.slug }));
}

export const dynamicParams = false;

export function generateMetadata({ params }: { params: { book: string } }): Metadata {
  const b = getBookBySlug(params.book);
  if (!b) return {};
  return pageMetadata({ title: b.title, description: b.subtitle, path: `/books/${b.slug}/` });
}

export default function BookCoverPage({ params }: { params: { book: string } }) {
  const book = getBookBySlug(params.book);
  if (!book) notFound();

  const posts = getAllPosts();
  const sections = getBookSections(book);
  const all = sections.flatMap((section) => section.entries);
  const words = all.reduce((sum, c) => {
    const p = posts.find((x) => x.slug === c.slug);
    return sum + (p?.wordCount ?? 0);
  }, 0);
  const minutes = Math.max(1, Math.round(words / 400));
  const division = getDivisionOfCategory(book.category);
  const first = all[0];
  const unit = bookUnit(book);
  const sourceBook = book.kind === 'source';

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
        <BookCover book={book} />
        <div className="book-hero-info">
          <h1>
            {book.title}
            {book.status === 'wip' && <span className="book-wip-badge">建设中</span>}
          </h1>
          <p className="book-hero-sub">{book.subtitle}</p>
          <div className="book-hero-meta">
            {book.parts.length} 部 · {getChapterCount(book)} {unit} · 约 {words.toLocaleString()} 字 · 通读约{' '}
            {Math.round(minutes / 60)} 小时
          </div>
          <div className="book-hero-meta">
            <Link href={`/library/${division?.id ?? 'computer'}/${encodeURIComponent(book.category)}/`}>
              所属书架：{book.category}
            </Link>
          </div>
          {first && (
            <Link href={`/books/${book.slug}/${first.slug}/`} className="book-start-btn">
              从第 1 {unit}开始读 →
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
          {sections.map((section) => (
            <div key={section.title} className="book-part">
              <div className="book-part-head">
                <h3>{section.title}</h3>
                {section.subtitle && <span className="book-part-sub">{section.subtitle}</span>}
              </div>
              <ol className="book-chapter-list">
                {section.entries.map((chapter) => {
                  const p = posts.find((post) => post.slug === chapter.slug);
                  return (
                    <li key={chapter.slug}>
                      <Link href={`/books/${book.slug}/${chapter.slug}/`} className="book-chapter-link">
                        <span className="book-chapter-no">
                          {section.kind === 'appendix' ? `附录 ${chapter.number}` : `第 ${chapter.number} ${unit}`}
                        </span>
                        <span className="book-chapter-title">{chapter.title ?? p?.title ?? chapter.slug}</span>
                        {p && <span className="book-chapter-time">{p.readingTime} 分钟</span>}
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      </section>

      <section className="book-section">
        <h2>{sourceBook ? '底本与延伸阅读' : '参考文献'}</h2>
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
          {sourceBook
            ? '作品原文与文学史导读分列。古代正文属于公有领域；数字录入与整理依所列底本页面条款提供，逐篇附固定修订地址。简繁转换不等于古籍校勘，异文另列校记。'
            : '本书各章为本馆原创内容，章节框架参照上述公开出版物与课程；引用与结论以原始文献为准。'}
        </p>
      </section>
    </div>
  );
}
