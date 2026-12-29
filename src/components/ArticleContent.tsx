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

/** 全书级别备注的关键词，这些条目已从各篇版本说明中移到书籍首页 */
const BOOK_LEVEL_NOTES = [
  '本固定四卷本有220个二级题项',
  '固定卷三《绝句》转引消歧义页',
];

/** 将 source 类文章的"底本与版本"等章节包装为可展开的 details 区域，并过滤全书级别备注 */
function wrapVersionSections(html: string): string {
  // 匹配包含 id="底本与版本" 或 id="底本异文与来源附记" 的 <h2> 及其后续内容直到下一个 <h2> 或文末
  const sectionPattern = /(<h2[^>]*id="(?:底本与版本|底本异文与来源附记)"[^>]*>[\s\S]*?<\/h2>)([\s\S]*?)(?=<h2|$)/g;
  return html.replace(sectionPattern, (_match, heading: string, body: string) => {
    // 过滤掉全书级别的备注条目
    let filtered = body;
    for (const note of BOOK_LEVEL_NOTES) {
      // 匹配包含该关键词的整个 <li>...</li>
      const escaped = note.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const liPattern = new RegExp(`<li>[^<]*${escaped}[\\s\\S]*?</li>\\s*`, 'g');
      filtered = filtered.replace(liPattern, '');
    }
    // 检查是否还有实质内容
    const hasContent = filtered.replace(/<[^>]*>/g, '').trim().length > 0;
    if (!hasContent) return '';
    // 提取纯文本标题
    const titleText = heading.replace(/<[^>]*>/g, '').replace(/#$/, '').trim();
    return `<details class="version-details"><summary>${titleText}</summary>${filtered}</details>`;
  });
}

/** 将 source 文章开头的 blockquote 来源说明移到诗句之后（版本说明之前） */
function moveSourceNoteAfterPoem(html: string): string {
  // 匹配开头的 <blockquote>...</blockquote>
  const bqMatch = html.match(/^(<blockquote>[\s\S]*?<\/blockquote>)\s*/);
  if (!bqMatch) return html;
  const bq = bqMatch[1];
  const rest = html.slice(bqMatch[0].length);
  // 在版本说明 details 之前插入 blockquote；如果没有版本说明则追加到末尾
  const detailsIdx = rest.indexOf('<details class="version-details">');
  if (detailsIdx !== -1) {
    return rest.slice(0, detailsIdx) + bq + '\n' + rest.slice(detailsIdx);
  }
  return rest + '\n' + bq;
}

export default function ArticleContent({ html, toc, pagefind = false, pagefindMeta, sourceText = false }: Props) {
  const articleRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string>('');
  const processedHtml = sourceText ? moveSourceNoteAfterPoem(wrapVersionSections(html)) : html;
  const rendered = splitArticleHtml(processedHtml).map((segment, index) => segment.type === 'prose' ? (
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
