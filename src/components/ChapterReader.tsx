'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { UnorderedListOutlined } from '@ant-design/icons';
import ArticleContent from './ArticleContent';
import type { TocItem } from '@/lib/posts';
import type { Book } from '@/lib/books';

interface Props {
  book: Book;
  currentSlug: string;
  currentNumber: string;
  html: string;
  toc: TocItem[];
  children: React.ReactNode;
}

export default function ChapterReader({
  book,
  currentSlug,
  currentNumber,
  html,
  toc,
  children,
}: Props) {
  const [activeId, setActiveId] = useState('');
  const [progress, setProgress] = useState(0);
  const { slug: bookSlug, title: bookTitle, parts } = book;
  let chapterNumber = 0;
  const chapters = parts.flatMap((part, partIndex) => part.chapters.map((chapter) => ({
    ...chapter,
    title: chapter.title ?? chapter.slug,
    number: String(++chapterNumber),
    partIndex,
  })));
  const currentPart = chapters.find((chapter) => chapter.slug === currentSlug)?.partIndex ?? 0;

  useEffect(() => {
    const updateProgress = () => {
      const root = document.documentElement;
      const distance = root.scrollHeight - window.innerHeight;
      setProgress(distance > 0 ? Math.min(100, Math.max(0, (window.scrollY / distance) * 100)) : 0);
    };
    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress);
    return () => {
      window.removeEventListener('scroll', updateProgress);
      window.removeEventListener('resize', updateProgress);
    };
  }, []);

  useEffect(() => {
    const headings = toc
      .map((item) => document.getElementById(item.id))
      .filter((item): item is HTMLElement => Boolean(item));
    if (!headings.length) return;
    const updateActive = () => {
      const threshold = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) + 100;
      let active = headings[0].id;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= threshold) active = heading.id;
        else break;
      }
      setActiveId(active);
    };
    updateActive();
    window.addEventListener('scroll', updateActive, { passive: true });
    return () => window.removeEventListener('scroll', updateActive);
  }, [toc]);

  const bookContents = (
    <nav className="chapter-book-nav" aria-label={`《${bookTitle}》目录`}>
      <Link href={`/books/${bookSlug}/`} className="chapter-book-name">{bookTitle}<span>完整目录</span></Link>
      {parts.map((part, partIndex) => (
        <details key={part.title} open={partIndex === currentPart} className="chapter-part">
          <summary>{part.title}<span>{part.chapters.length}</span></summary>
          <ol>
            {chapters.filter((chapter) => chapter.partIndex === partIndex).map((chapter) => (
              <li key={chapter.slug}>
                <Link href={`/books/${bookSlug}/${chapter.slug}/`} className={chapter.slug === currentSlug ? 'active' : ''} aria-current={chapter.slug === currentSlug ? 'page' : undefined}>
                  <span>{chapter.number}</span>{chapter.title}
                </Link>
              </li>
            ))}
          </ol>
        </details>
      ))}
    </nav>
  );

  return (
    <div className="chapter-experience">
      <button
        type="button"
        className="chapter-progress"
        role="progressbar"
        aria-label={`本章已读 ${Math.round(progress)}%，点击返回顶部`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        title="返回顶部"
      >
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <circle className="chapter-progress-track" cx="22" cy="22" r="18" pathLength="100" />
          <circle className="chapter-progress-value" cx="22" cy="22" r="18" pathLength="100" style={{ strokeDashoffset: 100 - progress }} />
        </svg>
        <span>{Math.round(progress)}<small>%</small></span>
      </button>
      <div className="chapter-mobile-tools">
        <details>
          <summary><UnorderedListOutlined /> 本书目录 <span>第 {currentNumber} 章</span></summary>
          <div className="chapter-mobile-book">{bookContents}</div>
        </details>
        {toc.length > 0 && <details>
          <summary>本章大纲 <span>{toc.length} 节</span></summary>
          <div className="chapter-mobile-outline">
            {toc.map((item) => <a key={item.id} href={`#${item.id}`} className={`depth-${item.depth}`}>{item.text}</a>)}
          </div>
        </details>}
      </div>

      <div className="chapter-reading-layout">
        <aside className="chapter-sidebar">{bookContents}</aside>
        <main className="chapter-main">
          <ArticleContent html={html} toc={[]} />
          {children}
        </main>
        {toc.length > 0 && (
          <aside className="chapter-outline" aria-label="本章大纲">
            <div className="toc-title">本章大纲</div>
            <ul className="toc-list">
              {toc.map((item) => (
                <li key={item.id} className={`depth-${item.depth}`}>
                  <a href={`#${item.id}`} className={activeId === item.id ? 'active' : ''} onClick={() => setActiveId(item.id)}>{item.text}</a>
                </li>
              ))}
            </ul>
            <div className="chapter-outline-meta"><span>第 {currentNumber} 章</span><span>{Math.round(progress)}%</span></div>
          </aside>
        )}
      </div>
    </div>
  );
}
