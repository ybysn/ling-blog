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
import { getAllBooks, getBookBySlug, getCanonicalPostPath } from '@/lib/book-registry';
import { searchPinyin } from '@/lib/pinyin';
import { getChapterCount, bookUnit } from '@/lib/books';
import { getAdjacentBookChapters, getBookSections } from '@/lib/book-content';
import { getPostBySlug, getAllPosts } from '@/lib/posts';
import ChapterReader from '@/components/ChapterReader';
import ArticleJsonLd from '@/components/ArticleJsonLd';
import { SITE, SOCIAL_IMAGE } from '@/lib/site';
import { taxonomySlug } from '@/lib/taxonomy';
import 'katex/dist/katex.min.css';

/** 从《书名·篇名》格式中解析出篇名（去掉书名号和书名前缀） */
function extractPoemTitle(fullTitle: string): string {
  // 匹配 《书名·篇名》 或 《书名·篇名 (消歧义)》
  const m = fullTitle.match(/《[^·]+·(.+?)》/);
  if (m) {
    // 去掉消歧义后缀如 " (杜甫)"
    return m[1].replace(/\s*\([^)]*\)\s*$/, '');
  }
  return fullTitle;
}

export function generateStaticParams() {
  return getAllBooks().flatMap((book) =>
    getBookSections(book)
      .flatMap((section) => section.entries)
      .map((chapter) => ({ book: book.slug, chapter: chapter.slug }))
  );
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: { book: string; chapter: string } }) {
  const book = getBookBySlug(params.book);
  const post = getPostBySlug(params.chapter);
  if (!book || !post) return {};
  const { self } = getAdjacentBookChapters(book, params.chapter);
  const appendix = self?.partTitle === '附录';
  const unit = bookUnit(book);
  const sourceBook = book.kind === 'source';
  const poemTitle = sourceBook ? extractPoemTitle(post.title) : post.title;
  const author = sourceBook && post.tags.length > 0 ? post.tags[0] : '';
  const seoTitle = sourceBook && author
    ? `${poemTitle} · ${author} · ${book.title}`
    : `${appendix ? `附录 ${self?.number ?? ''}` : `第 ${self?.number ?? ''} ${unit}`} ${post.title} · ${book.title}`;
  const title = sourceBook
    ? seoTitle
    : `${appendix ? `附录 ${self?.number ?? ''}` : `第 ${self?.number ?? ''} ${unit}`} ${post.title} · ${book.title}`;
  const url = getCanonicalPostPath(params.chapter);
  return {
    title,
    description: post.description,
    keywords: post.tags,
    alternates: { canonical: url },
    openGraph: {
      title,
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
      title,
      description: post.description,
      images: [SOCIAL_IMAGE.url],
    },
  };
}

export default async function ChapterPage({ params }: { params: { book: string; chapter: string } }) {
  const book = getBookBySlug(params.book);
  const post = getPostBySlug(params.chapter);
  if (!book || !post) notFound();

  const { prev, next, self } = getAdjacentBookChapters(book, params.chapter);
  if (!self) notFound();
  const appendix = self.partTitle === '附录';
  const unit = bookUnit(book);
  const sourceBook = book.kind === 'source';
  const currentLabel = appendix ? `附录 ${self.number}` : `第 ${self.number} ${unit}`;
  const bookIndex = getAllBooks().findIndex((item) => item.slug === book.slug) + 1;
  const poemTitle = sourceBook ? extractPoemTitle(post.title) : post.title;
  const poemAuthor = sourceBook && post.tags.length > 0 ? post.tags[0] : '';

  const allPosts = getAllPosts();
  const explicit = post.seeAlso
    .map((slug) => allPosts.find((item) => item.slug === slug))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const seeAlso = explicit.length
    ? explicit
    : allPosts.filter((item) => item.category === post.category && item.slug !== post.slug).slice(0, 4);

  // source 模式下过滤掉与作者重复的标签
  const displayTags = sourceBook ? post.tags.filter((t) => t !== poemAuthor) : post.tags;

  return (
    <article className={`chapter-article${sourceBook ? ' is-source-chapter' : ''}`}>
      <ArticleJsonLd post={post} path={getCanonicalPostPath(post.slug)} book={{ title: book.title, path: `/books/${book.slug}/` }} />
      <header className={`post-hero chapter-hero${sourceBook ? ' source-chapter-hero' : ''}`}>
        <div className={`post-hero-inner chapter-hero-inner${sourceBook ? ' source-chapter-hero-inner' : ''}`}>
          <div className="chapter-hero-top">
            <div className="chapter-hero-volume">VOL. {String(bookIndex).padStart(3, '0')} <span>/</span> {self.partTitle}</div>
            <div className="chapter-hero-number">{self.number}<span> / {appendix ? '附录' : `${getChapterCount(book)} ${unit}`}</span></div>
          </div>
          <nav className="post-hero-crumb" aria-label="位置">
            <Link href="/">首页</Link><span>/</span>
            <Link href="/books/">书目</Link><span>/</span>
            <Link href={`/books/${book.slug}/`}>{book.title}</Link><span>/</span>
            <span>{currentLabel}</span>
          </nav>
          {!sourceBook && <div className="chapter-hero-label">{currentLabel}</div>}
          <h1>{sourceBook ? poemTitle : post.title}</h1>
          {sourceBook && poemAuthor && <p className="chapter-hero-author">{poemAuthor}</p>}
          {!sourceBook && post.description && <p className="post-hero-desc">{post.description}</p>}
          {!sourceBook && (
            <div className="post-hero-meta">
              <span><CalendarOutlined /> {post.date}</span>
              <span><ClockCircleOutlined /> 约 {post.readingTime} 分钟 · {post.wordCount} 字</span>
            </div>
          )}
          {!sourceBook && displayTags.length > 0 && (
            <div className="chapter-hero-tags">
              {displayTags.map((tag) => (
                <Link key={tag} href={`/tags/${taxonomySlug(tag)}/`}>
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
        currentLabel={currentLabel}
        html={post.html}
        toc={post.toc}
        pagefindMeta={{ title: post.title, description: post.description, category: post.category, tags: post.tags, aliases: post.aliases, date: post.date, ...searchPinyin(post.title, post.category, ...post.tags, ...post.aliases) }}
      >
        {seeAlso.length > 0 && (
          <section className="see-also" aria-label="参见">
            <h2 className="see-also-title">参见</h2>
            <div className="see-also-grid">
              {seeAlso.map((item) => (
                <Link key={item.slug} href={getCanonicalPostPath(item.slug)} className="see-also-card">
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
              <span className="post-nav-label"><ArrowLeftOutlined /> 上一{unit} · {prev.partTitle === '附录' ? `附录 ${prev.number}` : `第 ${prev.number} ${unit}`}</span>
              <span className="post-nav-title">{prev.title}</span>
            </Link>
          ) : <span />}
          {next ? (
            <Link href={`/books/${book.slug}/${next.slug}/`} className="post-nav-card next">
              <span className="post-nav-label">下一{unit} · {next.partTitle === '附录' ? `附录 ${next.number}` : `第 ${next.number} ${unit}`} <ArrowRightOutlined /></span>
              <span className="post-nav-title">{next.title}</span>
            </Link>
          ) : (
            <Link href={`/books/${book.slug}/`} className="post-nav-card next">
              <span className="post-nav-label">已读完 <ArrowRightOutlined /></span>
              <span className="post-nav-title">返回《{book.title}》目录</span>
            </Link>
          )}
        </nav>
        {sourceBook && (
          <div className="source-chapter-meta">
            <span>{post.date}</span>
            {displayTags.length > 0 && (
              <>
                <span className="meta-sep">·</span>
                {displayTags.map((tag, i) => (
                  <React.Fragment key={tag}>
                    {i > 0 && <span className="meta-sep">·</span>}
                    <Link href={`/tags/${taxonomySlug(tag)}/`}>{tag}</Link>
                  </React.Fragment>
                ))}
              </>
            )}
          </div>
        )}
        <div className="chapter-back-toc">
          <Link href={`/books/${book.slug}/`}><UnorderedListOutlined /> 返回《{book.title}》完整目录</Link>
        </div>
      </ChapterReader>
    </article>
  );
}
