import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Tag } from 'antd';
import {
  CalendarOutlined,
  ClockCircleOutlined,
  ArrowLeftOutlined,
  ArrowRightOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { getAllBooks, getBookBySlug } from '@/lib/book-registry';
import { getAdjacentChapters, getChapterCount } from '@/lib/books';
import { getPostBySlug, getAllPosts } from '@/lib/posts';
import ChapterReader from '@/components/ChapterReader';

export function generateStaticParams() {
  const out: { book: string; chapter: string }[] = [];
  for (const book of getAllBooks()) {
    for (const part of book.parts) {
      for (const chapter of part.chapters) {
        out.push({ book: book.slug, chapter: chapter.slug });
      }
    }
  }
  return out;
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: { book: string; chapter: string } }) {
  const book = getBookBySlug(params.book);
  const post = await getPostBySlug(params.chapter);
  if (!book || !post) return {};
  const { self } = getAdjacentChapters(book, params.chapter);
  return {
    title: `第 ${self?.number ?? ''} 章 ${post.title} · ${book.title}`,
    description: post.description,
    keywords: post.tags,
  };
}

export default async function ChapterPage({ params }: { params: { book: string; chapter: string } }) {
  const book = getBookBySlug(params.book);
  const post = await getPostBySlug(params.chapter);
  if (!book || !post) notFound();

  const { prev, next, self } = getAdjacentChapters(book, params.chapter);
  if (!self) notFound();

  const allPosts = getAllPosts();
  const explicit = post.seeAlso
    .map((slug) => allPosts.find((item) => item.slug === slug))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const seeAlso = explicit.length
    ? explicit
    : allPosts.filter((item) => item.category === post.category && item.slug !== post.slug).slice(0, 4);

  return (
    <article className="chapter-article">
      <header className="post-hero chapter-hero">
        <div className="post-hero-inner chapter-hero-inner">
          <div className="chapter-hero-top">
            <div className="chapter-hero-volume">VOL. 001 <span>/</span> {self.partTitle}</div>
            <div className="chapter-hero-number">{self.number}<span> / {getChapterCount(book)}</span></div>
          </div>
          <nav className="post-hero-crumb" aria-label="位置">
            <Link href="/">首页</Link><span>/</span>
            <Link href="/books/">书目</Link><span>/</span>
            <Link href={`/books/${book.slug}/`}>{book.title}</Link><span>/</span>
            <span>第 {self.number} 章</span>
          </nav>
          <div className="chapter-hero-label">第 {self.number} 章</div>
          <h1>{post.title}</h1>
          {post.description && <p className="post-hero-desc">{post.description}</p>}
          <div className="post-hero-meta">
            <span><CalendarOutlined /> {post.date}</span>
            <span><ClockCircleOutlined /> 约 {post.readingTime} 分钟 · {post.wordCount} 字</span>
          </div>
          {post.tags.length > 0 && (
            <div className="chapter-hero-tags">
              {post.tags.map((tag) => (
                <Link key={tag} href={`/tags/${encodeURIComponent(tag)}/`}>
                  <Tag style={{ marginInlineEnd: 0 }}>{tag}</Tag>
                </Link>
              ))}
            </div>
          )}
        </div>
      </header>

      <ChapterReader
        book={book}
        currentSlug={post.slug}
        currentNumber={self.number}
        html={post.html}
        toc={post.toc}
      >
        {seeAlso.length > 0 && (
          <section className="see-also" aria-label="参见">
            <h2 className="see-also-title">参见</h2>
            <div className="see-also-grid">
              {seeAlso.map((item) => (
                <Link key={item.slug} href={`/posts/${item.slug}/`} className="see-also-card">
                  <span className="see-also-cat">{item.category}</span>
                  <span className="see-also-name">{item.title}</span>
                  <span className="see-also-desc">{item.description}</span>
                </Link>
              ))}
            </div>
          </section>
        )}
        <nav className="post-nav chapter-post-nav" aria-label="章节导航">
          {prev ? (
            <Link href={`/books/${book.slug}/${prev.slug}/`} className="post-nav-card prev">
              <span className="post-nav-label"><ArrowLeftOutlined /> 上一章 · 第 {prev.number} 章</span>
              <span className="post-nav-title">{prev.title}</span>
            </Link>
          ) : <span />}
          {next ? (
            <Link href={`/books/${book.slug}/${next.slug}/`} className="post-nav-card next">
              <span className="post-nav-label">下一章 · 第 {next.number} 章 <ArrowRightOutlined /></span>
              <span className="post-nav-title">{next.title}</span>
            </Link>
          ) : (
            <Link href={`/books/${book.slug}/`} className="post-nav-card next">
              <span className="post-nav-label">已读完 <ArrowRightOutlined /></span>
              <span className="post-nav-title">返回《{book.title}》目录</span>
            </Link>
          )}
        </nav>
        <div className="chapter-back-toc">
          <Link href={`/books/${book.slug}/`}><UnorderedListOutlined /> 返回《{book.title}》完整目录</Link>
        </div>
      </ChapterReader>
    </article>
  );
}
