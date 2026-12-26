'use client';

import React, { useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import type { TocItem } from '@/lib/posts';

interface Props {
  html: string;
  toc: TocItem[];
}

export default function ArticleContent({ html, toc }: Props) {
  const articleRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string>('');

  /* 给每个 <pre> 注入复制按钮 */
  useEffect(() => {
    const root = articleRef.current;
    if (!root) return;

    const preList = Array.from(root.querySelectorAll('pre'));
    const cleanups: (() => void)[] = [];

    preList.forEach((pre) => {
      if (pre.querySelector('.code-copy-btn')) return;
      pre.style.position = 'relative';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'code-copy-btn';
      btn.textContent = '复制';
      btn.setAttribute('aria-label', '复制代码');

      const onClick = async () => {
        const code = pre.querySelector('code')?.textContent ?? '';
        try {
          await navigator.clipboard.writeText(code);
          btn.textContent = '已复制';
          message.success('代码已复制到剪贴板');
        } catch {
          btn.textContent = '复制失败';
        }
        window.setTimeout(() => {
          btn.textContent = '复制';
        }, 1500);
      };

      btn.addEventListener('click', onClick);
      pre.appendChild(btn);
      cleanups.push(() => btn.removeEventListener('click', onClick));
    });

    return () => cleanups.forEach((fn) => fn());
  }, [html]);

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
        <div dangerouslySetInnerHTML={{ __html: html }} />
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
