import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Tag } from 'antd';
import {
  CalendarOutlined,
  ClockCircleOutlined,
  ArrowLeftOutlined,
  ArrowRightOutlined,
  BookOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { getAllBooks, getBookBySlug } from '@/lib/book-registry';
import { getAdjacentChapters } from '@/lib/books';
import { getPostBySlug, getAllPosts } from '@/lib/posts';
import ArticleContent from '@/components/ArticleContent';

export function generateStaticParams() {
  const out: { book: string; chapter: string }[] = [];
  for (const b of getAllBooks()) {
    for (const part of b.parts) {
      for (const ch of part.chapters) {
        out.push({ book: b.slug, chapter: ch.slug });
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

export default async function ChapterPage({
  params,
}: {
  params: { book: string; chapter: string };
}) {
  const book = getBookBySlug(params.book);
  const post = await getPostBySlug(params.chapter);
  if (!book || !post) notFound();

  const { prev, next, self } = getAdjacentChapters(book, params.chapter);
  if (!self) notFound();

  const allPosts = getAllPosts();
  const explicit = post.seeAlso
    .map((s) => allPosts.find((p) => p.slug === s))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const seeAlso = explicit.length
    ? explicit
    : allPosts.filter((p) => p.category === post.category && p.slug !== post.slug).slice(0, 4);

  return (
    <article>
      <header className="post-hero chapter-hero">
        <div className="post-hero-inner">
          <div className="post-hero-crumb">
            <Link href="/">首页</Link>
            <span>/</span>
            <Link href="/books/">书目</Link>
            <span>/</span>
            <Link href={`/books/${book.slug}/`}>{book.title}</Link>
            <span>/</span>
            <span>第 {self.number} 章</span>
          </div>

          <div className="chapter-kicker">
            <BookOutlined /> 《{book.title}》 {self.partTitle} · 第 {self.number} 章
          </div>

          <h1>{post.title}</h1>
          {post.description && <p className="post-hero-desc">{post.description}</p>}
          <div className="post-hero-meta">
            <span>
              <CalendarOutlined /> {post.date}
            </span>
            <span>
              <ClockCircleOutlined /> 约 {post.readingTime} 分钟 · {post.wordCount} 字
            </span>
          </div>
          {post.tags.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
              {post.tags.map((tag) => (
                <Link key={tag} href={`/tags/${encodeURIComponent(tag)}/`}>
                  <Tag style={{ marginInlineEnd: 0 }}>{tag}</Tag>
                </Link>
              ))}
            </div>
          )}
        </div>
      </header>

      <ArticleContent html={post.html} toc={post.toc} />

      {seeAlso.length > 0 && (
        <section className="see-also" aria-label="参见">
          <h2 className="see-also-title">参见</h2>
          <div className="see-also-grid">
            {seeAlso.map((p) => (
              <Link key={p.slug} href={`/posts/${p.slug}/`} className="see-also-card">
                <span className="see-also-cat">{p.category}</span>
                <span className="see-also-name">{p.title}</span>
                <span className="see-also-desc">{p.description}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div
        className="post-layout"
        style={{ gridTemplateColumns: 'minmax(0, var(--reading-width))', marginTop: 0 }}
      >
        <nav className="post-nav" aria-label="章节导航">
          {prev ? (
            <Link href={`/books/${book.slug}/${prev.slug}/`} className="post-nav-card prev">
              <span className="post-nav-label">
                <ArrowLeftOutlined /> 上一章 · 第 {prev.number} 章
              </span>
              <span className="post-nav-title">{prev.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link href={`/books/${book.slug}/${next.slug}/`} className="post-nav-card next">
              <span className="post-nav-label">
                下一章 · 第 {next.number} 章 <ArrowRightOutlined />
              </span>
              <span className="post-nav-title">{next.title}</span>
            </Link>
          ) : (
            <Link href={`/books/${book.slug}/`} className="post-nav-card next">
              <span className="post-nav-label">
                已读完 <ArrowRightOutlined />
              </span>
              <span className="post-nav-title">返回《{book.title}》目录</span>
            </Link>
          )}
        </nav>

        <div className="chapter-back-toc">
          <Link href={`/books/${book.slug}/`}>
            <UnorderedListOutlined /> 返回《{book.title}》完整目录
          </Link>
        </div>
      </div>
    </article>
  );
}
