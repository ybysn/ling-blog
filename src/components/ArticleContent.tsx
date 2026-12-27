'use client';

import React, { useEffect, useRef, useState } from 'react';
import CodeCopyButton from './CodeCopyButton';
import type { TocItem } from '@/lib/posts';

interface Props {
  html: string;
  toc: TocItem[];
}

interface CodeBlock {
  id: string;
  code: string;
}

function decodeEntities(value: string) {
  return value.replace(/<[^>]*>/g, '').replace(/</g, '<').replace(/>/g, '>').replace(/"/g, '"').replace(/'/g, "'").replace(/&/g, '&');
}

export default function ArticleContent({ html, toc }: Props) {
  const articleRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string>('');
  const blocks: CodeBlock[] = [];
  const pattern = /<pre(?:\s[^>]*)?>[\s\S]*?<\/pre>/g;
  let match: RegExpExecArray | null;
  let last = 0;
  const rendered: React.ReactNode[] = [];

  while ((match = pattern.exec(html)) !== null) {
    const code = match[0].replace(/^<pre(?:\s[^>]*)?>/, '').replace(/<\/pre>$/, '');
    const id = String(blocks.length);
    rendered.push(
      <div key={`code-${id}`} className="code-block">
        <div dangerouslySetInnerHTML={{ __html: html.slice(last, pattern.lastIndex) }} />
        <CodeCopyButton code={decodeEntities(code)} id={id} />
      </div>
    );
    blocks.push({ id, code: decodeEntities(code) });
    last = pattern.lastIndex;
  }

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
      <div className="article-content" id="article-content" ref={articleRef} tabIndex={-1} aria-label="正文">
        <a className="skip-link article-skip-link" href="#article-content">跳到正文</a>
        {rendered.length > 0 ? <>{rendered}<div dangerouslySetInnerHTML={{ __html: html.slice(last) }} /></> : <div dangerouslySetInnerHTML={{ __html: html }} />}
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
