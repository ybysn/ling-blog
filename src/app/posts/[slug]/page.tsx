import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Tag } from 'antd';
import { CalendarOutlined, ClockCircleOutlined, FolderOutlined, ArrowLeftOutlined, ArrowRightOutlined } from '@ant-design/icons';
import { getAllPosts, getAdjacentPosts, getPostBySlug } from '@/lib/posts';
import { getDivisionOfCategory } from '@/lib/library';
import { getBookLocation, getCanonicalPostPath } from '@/lib/book-registry';
import { searchPinyin } from '@/lib/pinyin';
import { getAdjacentBookChapters } from '@/lib/book-content';
import ArticleContent from '@/components/ArticleContent';
import ArticleJsonLd from '@/components/ArticleJsonLd';
import { SITE, SOCIAL_IMAGE } from '@/lib/site';
import { taxonomySlug } from '@/lib/taxonomy';
import 'katex/dist/katex.min.css';

export function generateStaticParams() {
  return getAllPosts().map((p) => ({ slug: p.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const post = getPostBySlug(params.slug);
  if (!post) return {};
  const url = getCanonicalPostPath(params.slug);
  const isChapterAlias = Boolean(getBookLocation(params.slug));
  return {
    title: post.title,
    description: post.description,
    keywords: post.tags,
    alternates: { canonical: url },
    ...(isChapterAlias ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title: post.title,
      description: post.description,
      type: 'article',
      url,
      publishedTime: post.date,
      modifiedTime: post.updated || post.date,
      authors: [SITE.author],
      tags: post.tags,
      images: [SOCIAL_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: post.title,
      description: post.description,
      images: [SOCIAL_IMAGE.url],
    },
  };
}

export default async function PostPage({ params }: { params: { slug: string } }) {
  const post = getPostBySlug(params.slug);
  if (!post) notFound();

  const { prev, next } = getAdjacentPosts(params.slug);
  const division = getDivisionOfCategory(post.category);
  const location = getBookLocation(params.slug);
  const book = location?.book ?? null;
  const chapterNav = book ? getAdjacentBookChapters(book, params.slug) : null;
  const allPosts = getAllPosts();
  const explicit = post.seeAlso
    .map((s) => allPosts.find((p) => p.slug === s))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const seeAlso = explicit.length
    ? explicit
    : allPosts.filter((p) => p.category === post.category && p.slug !== post.slug).slice(0, 4);

  return (
    <article className="library-entry" data-reading-id={post.slug}>
      <ArticleJsonLd post={post} path={getCanonicalPostPath(post.slug)} book={book ? { title: book.title, path: `/books/${book.slug}/` } : undefined} />
      <header className="post-hero entry-hero">
        <div className="post-hero-inner">
          <div className="post-hero-crumb">
            <Link href="/">首页</Link>
            <span>/</span>
            {division && (
              <>
                <Link href={`/library/${division.id}/`}>{division.name}</Link>
                <span>/</span>
              </>
            )}
            <Link
              href={`/library/${division?.id ?? 'computer'}/${encodeURIComponent(post.category)}/`}
            >
              {post.category}
            </Link>
          </div>
          {book && chapterNav?.self && (
            <div className="post-book-banner">
              <span>
                本章收录于《<Link href={`/books/${book.slug}/`}>{book.title}</Link>》
                {' '}{chapterNav.self.partTitle === '附录' ? `附录 ${chapterNav.self.number}` : `第 ${chapterNav.self.number} 章`}
              </span>
              <Link href={`/books/${book.slug}/${params.slug}/`} className="post-book-link">
                以章节模式阅读 →
              </Link>
            </div>
          )}
          <h1>{post.title}</h1>
          {post.description && <p className="post-hero-desc">{post.description}</p>}
          <div className="post-hero-meta">
            <span><CalendarOutlined /> {post.date}</span>
            {post.updated && post.updated !== post.date && <span>更新于 {post.updated}</span>}
            <span><ClockCircleOutlined /> 约 {post.readingTime} 分钟 · {post.wordCount} 字</span>
            <span><FolderOutlined /> {post.category}</span>
          </div>
          {post.tags.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
              {post.tags.map((tag) => (
                <Link key={tag} href={`/tags/${taxonomySlug(tag)}/`}>
                  <Tag style={{ marginInlineEnd: 0 }}>{tag}</Tag>
                </Link>
              ))}
            </div>
          )}
          {post.aliases.length > 0 && (
            <div className="entry-aliases">
              <span className="entry-aliases-label">别名</span>
              {post.aliases.map((a) => (
                <span key={a} className="entry-alias">
                  {a}
                </span>
              ))}
            </div>
          )}
        </div>
      </header>

      <ArticleContent html={post.html} toc={post.toc} pagefind={!book} pagefindMeta={book ? undefined : { title: post.title, description: post.description, category: post.category, tags: post.tags, aliases: post.aliases, date: post.date, ...searchPinyin(post.title, post.category, ...post.tags, ...post.aliases) }} />

      <div className="post-footer">
        {seeAlso.length > 0 && (
          <section className="see-also" aria-label="参见">
            <h2 className="see-also-title">参见</h2>
            <div className="see-also-grid">
              {seeAlso.map((p) => (
                <Link key={p.slug} href={getCanonicalPostPath(p.slug)} className="see-also-card">
                  <span className="see-also-cat">{p.category}</span>
                  <span className="see-also-name">{p.title}</span>
                  <span className="see-also-desc">{p.description}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <nav className="post-nav" aria-label={book ? '章节导航' : '上下篇'}>
          {book && chapterNav ? (
            <>
              {chapterNav.prev ? (
                <Link href={`/books/${book.slug}/${chapterNav.prev.slug}/`} className="post-nav-card prev">
                  <span className="post-nav-label"><ArrowLeftOutlined /> 上一章 · 第 {chapterNav.prev.number} 章</span>
                  <span className="post-nav-title">{chapterNav.prev.title}</span>
                </Link>
              ) : <span />}
              {chapterNav.next ? (
                <Link href={`/books/${book.slug}/${chapterNav.next.slug}/`} className="post-nav-card next">
                  <span className="post-nav-label">下一章 · 第 {chapterNav.next.number} 章 <ArrowRightOutlined /></span>
                  <span className="post-nav-title">{chapterNav.next.title}</span>
                </Link>
              ) : (
                <Link href={`/books/${book.slug}/`} className="post-nav-card next">
                  <span className="post-nav-label">已读完 <ArrowRightOutlined /></span>
                  <span className="post-nav-title">返回《{book.title}》目录</span>
                </Link>
              )}
            </>
          ) : (
            <>
              {prev ? (
                <Link href={getCanonicalPostPath(prev.slug)} className="post-nav-card prev">
                  <span className="post-nav-label"><ArrowLeftOutlined /> 上一篇</span>
                  <span className="post-nav-title">{prev.title}</span>
                </Link>
              ) : <span />}
              {next ? (
                <Link href={getCanonicalPostPath(next.slug)} className="post-nav-card next">
                  <span className="post-nav-label">下一篇 <ArrowRightOutlined /></span>
                  <span className="post-nav-title">{next.title}</span>
                </Link>
              ) : null}
            </>
          )}
        </nav>
      </div>
    </article>
  );
}
