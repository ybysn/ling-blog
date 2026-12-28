'use client';

import React, { useEffect, useRef, useState } from 'react';
import CodeCopyButton from './CodeCopyButton';
import type { TocItem } from '@/lib/posts';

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
  html: string;
  toc: TocItem[];
  pagefind?: boolean;
  pagefindMeta?: PagefindMeta;
  sourceText?: boolean;
}

export function decodeEntities(value: string) {
  const amp = String.fromCharCode(38);
  const decodeCodePoint = (input: string, entity: string) => {
    const point = Number(input);
    return Number.isInteger(point) && point >= 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point)
      : entity;
  };
  return value
    .replace(/<[^>]*>/g, '')
    .replaceAll(amp + 'lt;', '<')
    .replaceAll(amp + 'gt;', '>')
    .replaceAll(amp + 'quot;', '"')
    .replaceAll(amp + '#39;', "'")
    .replaceAll(amp + '#039;', "'")
    .replaceAll(amp + 'apos;', "'")
    .replace(new RegExp(amp + '#x([0-9a-f]+);', 'gi'), (entity, hex: string) => decodeCodePoint(`0x${hex}`, entity))
    .replace(new RegExp(amp + '#([0-9]+);', 'g'), (entity, decimal: string) => decodeCodePoint(decimal, entity))
    .replaceAll(amp + 'nbsp;', '\u00a0')
    .replaceAll(amp + 'amp;', amp);
}

export function splitArticleHtml(html: string) {
  const pattern = /<pre(?:\s[^>]*)?>[\s\S]*?<\/pre>/g;
  const segments: ({ type: 'prose'; html: string } | { type: 'code'; id: string; html: string; code: string })[] = [];
  let match: RegExpExecArray | null;
  let last = 0;
  let index = 0;
  while ((match = pattern.exec(html)) !== null) {
    const before = html.slice(last, match.index);
    if (before) segments.push({ type: 'prose', html: before });
    const code = match[0].replace(/^<pre(?:\s[^>]*)?>/, '').replace(/<\/pre>$/, '');
    segments.push({ type: 'code', id: String(index), html: match[0], code: decodeEntities(code) });
    index += 1;
    last = pattern.lastIndex;
  }
  const after = html.slice(last);
  if (after || !segments.length) segments.push({ type: 'prose', html: after });
  return segments;
}

export default function ArticleContent({ html, toc, pagefind = false, pagefindMeta, sourceText = false }: Props) {
  const articleRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string>('');
  const rendered = splitArticleHtml(html).map((segment, index) => segment.type === 'prose' ? (
    <div key={`prose-${index}`} dangerouslySetInnerHTML={{ __html: segment.html }} />
  ) : (
    <div key={`code-${segment.id}`} className="code-block">
      <div dangerouslySetInnerHTML={{ __html: segment.html }} />
      <CodeCopyButton code={segment.code} />
    </div>
  ));

  /* 滚动监听，高亮当前目录项 */
  useEffect(() => {
    if (!toc.length) return;
    const headings = toc
      .map((t) => document.getElementById(t.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (!headings.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length) setActiveId(visible[0].target.id);
      },
      { rootMargin: '-72px 0px -70% 0px', threshold: [0, 1] }
    );

    headings.forEach((h) => observer.observe(h));
    return () => observer.disconnect();
  }, [toc]);

  return (
    <div className="post-layout">
      {pagefind && pagefindMeta && (
        <div className="sr-only" hidden aria-hidden="true">
          <span data-pagefind-meta="title">{pagefindMeta.title}</span>
          <span data-pagefind-meta="description">{pagefindMeta.description}</span>
          <span data-pagefind-meta="category">{pagefindMeta.category}</span>
          <span data-pagefind-meta="tags">{pagefindMeta.tags.join('|')}</span>
          <span data-pagefind-meta="aliases">{pagefindMeta.aliases.join('|')}</span>
          <span data-pagefind-meta="date">{pagefindMeta.date}</span>
          <span data-pagefind-meta="pinyin">{pagefindMeta.pinyin}</span>
          <span data-pagefind-meta="initials">{pagefindMeta.initials}</span>
        </div>
      )}
      <div className={`article-content${sourceText ? ' source-text' : ''}`} id="article-content" ref={articleRef} tabIndex={-1} aria-label="正文" data-pagefind-body={pagefind ? '' : undefined}>
        <a className="skip-link article-skip-link" href="#article-content">跳到正文</a>
        {rendered}
      </div>

      {toc.length > 0 && (
        <aside className="toc-wrap" aria-label="文章目录">
          <div className="toc-title">目录</div>
          <ul className="toc-list">
            {toc.map((item) => (
              <li key={item.id} className={`depth-${item.depth}`}>
                <a
                  href={`#${item.id}`}
                  className={activeId === item.id ? 'active' : ''}
                  onClick={() => setActiveId(item.id)}
                >
                  {item.text}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  );
}
