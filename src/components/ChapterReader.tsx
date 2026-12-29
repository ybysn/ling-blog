'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { UnorderedListOutlined } from '@ant-design/icons';
import ArticleContent from './ArticleContent';
import type { TocItem } from '@/lib/posts';
import type { Book } from '@/lib/books';
import { getBookSections } from '@/lib/book-content';

interface PagefindMeta {
  title: string;
  description: string;
  category: string;
  tags: string[];
  aliases: string[];
  date: string;
  pinyin: string;
  initials: string;
}

interface Props {
  book: Book;
  currentSlug: string;
  currentNumber: string;
  currentLabel: string;
  html: string;
  toc: TocItem[];
  pagefindMeta: PagefindMeta;
  children: React.ReactNode;
}

export default function ChapterReader({
  book,
  currentSlug,
  currentNumber,
  currentLabel,
  html,
  toc,
  pagefindMeta,
  children,
}: Props) {
  const [activeId, setActiveId] = useState('');
  const [progress, setProgress] = useState(0);
  const { slug: bookSlug, title: bookTitle } = book;
  const sections = getBookSections(book);
  const chapters = sections.flatMap((section) => section.entries);
  const currentSection = chapters.find((chapter) => chapter.slug === currentSlug)?.partTitle;
  const sourceBook = book.kind === 'source';

  // source 模式下，过滤掉版本说明类标题后，如果没有实际章节标题则不显示大纲
  const VERSION_HEADINGS = ['底本与版本', '底本异文与来源附记'];
  const filteredToc = sourceBook ? toc.filter((item) => !VERSION_HEADINGS.includes(item.text)) : toc;
  const hasOutline = filteredToc.length > 0;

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

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotionPreference = () => document.documentElement.classList.toggle('reduce-motion', media.matches);
    syncMotionPreference();
    media.addEventListener('change', syncMotionPreference);
    return () => {
      media.removeEventListener('change', syncMotionPreference);
      document.documentElement.classList.remove('reduce-motion');
    };
  }, []);

  const bookContents = (
    <nav className={`chapter-book-nav${sourceBook ? ' source-book-nav' : ''}`} aria-label={`《${bookTitle}》目录`}>
      <Link href={`/books/${bookSlug}/`} className="chapter-book-name">{bookTitle}<span>完整目录</span></Link>
      {sourceBook ? (
        <div className="source-book-jumps" aria-label="按原典部分浏览">
          {sections.map((section, index) => <a key={section.title} href={`#source-part-${index}`}>{section.title}<span>{section.entries.length}</span></a>)}
        </div>
      ) : null}
      {sections.map((section, index) => (
        <details key={section.title} id={`source-part-${index}`} open={section.title === currentSection} className={`chapter-part${sourceBook ? ' source-book-part' : ''}`}>
          <summary>{section.title}<span>{section.entries.length}{sourceBook ? '篇' : ''}</span></summary>
          <ol>
            {section.entries.map((chapter) => (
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
    <div className="chapter-experience" data-reading-id={currentSlug}>
      <button
        type="button"
        className="chapter-progress"
        aria-label={`返回顶部，本章已读 ${Math.round(progress)}%`}
        onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}
        title="返回顶部"
      >
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <circle className="chapter-progress-track" cx="22" cy="22" r="18" pathLength="100" />
          <circle className="chapter-progress-value" cx="22" cy="22" r="18" pathLength="100" style={{ strokeDashoffset: 100 - progress }} />
        </svg>
        <span aria-hidden="true">{Math.round(progress)}<small>%</small></span>
      </button>
      <output className="chapter-progress-status" aria-label="本章阅读进度">
        {Math.round(progress)}%
      </output>
      <div className="chapter-mobile-tools">
        <details>
          <summary><UnorderedListOutlined /> 本书目录 <span>{currentLabel}</span></summary>
          <div className="chapter-mobile-book">{bookContents}</div>
        </details>
        {hasOutline && <details>
          <summary>本章大纲 <span>{filteredToc.length} 节</span></summary>
          <div className="chapter-mobile-outline">
            {filteredToc.map((item) => <a key={item.id} href={`#${item.id}`} className={`depth-${item.depth}`}>{item.text}</a>)}
          </div>
        </details>}
      </div>

      <div className={`chapter-reading-layout${sourceBook ? ' is-source-layout' : ''}`}>
        <aside className="chapter-sidebar">{bookContents}</aside>
        <div className="chapter-main">
          <ArticleContent html={html} toc={[]} pagefind pagefindMeta={pagefindMeta} sourceText={sourceBook} />
          {children}
        </div>
        {hasOutline && (
          <aside className="chapter-outline" aria-label="本章大纲">
            <div className="toc-title">本章大纲</div>
            <ul className="toc-list">
              {filteredToc.map((item) => (
                <li key={item.id} className={`depth-${item.depth}`}>
                  <a href={`#${item.id}`} className={activeId === item.id ? 'active' : ''} onClick={() => setActiveId(item.id)}>{item.text}</a>
                </li>
              ))}
            </ul>
            <div className="chapter-outline-meta"><span>{currentLabel}</span><span>{Math.round(progress)}%</span></div>
          </aside>
        )}
      </div>
    </div>
  );
}
