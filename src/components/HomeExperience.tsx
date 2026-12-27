'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRightOutlined, PauseOutlined, PlayCircleOutlined, SearchOutlined } from '@ant-design/icons';
import type { Book } from '@/lib/books';
import BookCover from './BookCover';

export default function HomeExperience({ book, stats }: { book: Book; stats: { volumes: number; chapters: number; posts: number; divisions: number; paths: number } }) {
  const [paused, setPaused] = useState(false);
  const [active, setActive] = useState<'computer' | 'literature'>('computer');
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true);
  }, []);

  const move = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (paused || event.pointerType === 'touch') return;
    const root = stageRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    root.style.setProperty('--library-x', `${((event.clientX - rect.left) / rect.width - 0.5) * 3}deg`);
    root.style.setProperty('--library-y', `${((event.clientY - rect.top) / rect.height - 0.5) * -2}deg`);
  }, [paused]);

  return (
    <section className="m3-hero" onPointerMove={move} onPointerLeave={() => {
      stageRef.current?.style.setProperty('--library-x', '0deg');
      stageRef.current?.style.setProperty('--library-y', '0deg');
    }}>
      <div className="m3-hero-copy">
        <div className="m3-hero-copy-inner">
          <span className="m3-overline"><i /> 一座持续生长的个人图书馆</span>
          <h1>让知识，<br /><span>成为空间。</span></h1>
          <p>从计算机科学到中国文学。<br />把零散的阅读，整理成可以反复走进的世界。</p>
          <div className="m3-hero-actions">
            <Link href="/library/" className="m3-button m3-button-filled">开始探索 <ArrowRightOutlined /></Link>
            <button className="m3-button m3-button-text" type="button" onClick={() => window.dispatchEvent(new Event('ling:open-search'))}><SearchOutlined /> 检索馆藏</button>
          </div>
        </div>
        <div className="m3-hero-caption"><span>{stats.posts} 件馆藏</span><span>{stats.divisions} 座分馆</span><span>{stats.paths} 条阅读路径</span></div>
      </div>

      <div className={`m3-library-canvas tone-${active} ${paused ? 'is-paused' : ''}`} ref={stageRef}>
        <div className="m3-canvas-toolbar">
          <div className="m3-segmented" role="group" aria-label="选择分馆">
            <button type="button" className={active === 'computer' ? 'selected' : ''} aria-pressed={active === 'computer'} onClick={() => setActive('computer')}>计算机科学</button>
            <button type="button" className={active === 'literature' ? 'selected' : ''} aria-pressed={active === 'literature'} onClick={() => setActive('literature')}>中国文学</button>
          </div>
          <button className="m3-icon-button" type="button" onClick={() => setPaused(!paused)} aria-label={paused ? '开启动效' : '暂停动效'} title={paused ? '开启动效' : '暂停动效'}>
            {paused ? <PlayCircleOutlined /> : <PauseOutlined />}
          </button>
        </div>
        <div className="m3-shape m3-shape-arch" aria-hidden="true"><span>知</span></div>
        <div className="m3-canvas-grid" aria-hidden="true" />

        {active === 'computer' ? (
          <div className="m3-book-composition" key="computer">
            <div className="m3-book-shadow" />
            <Link href={`/books/${book.slug}/`} className="m3-canvas-book" aria-label="打开《数据结构与算法》"><BookCover book={book} /></Link>
            <div className="m3-floating-card m3-floating-algorithm"><span>当前藏书</span><strong>{stats.volumes} 部 · {stats.chapters} 章</strong><small>完整教材路径</small></div>
            <Link href="/library/computer/" className="m3-floating-card m3-floating-topic"><span className="m3-mini-symbol">⌘</span><div><strong>计算机科学</strong><small>从基础到系统</small></div><ArrowRightOutlined /></Link>
          </div>
        ) : (
          <div className="m3-literature-composition" key="literature">
            <span className="m3-literature-seal">凌<br />藏</span>
            <div className="m3-literature-quote">「<span>诗三百，</span><br /><span>一言以蔽之，</span><br /><span>曰思无邪。</span>」</div>
            <Link href="/library/literature/" className="m3-floating-card m3-floating-topic"><span className="m3-mini-symbol">文</span><div><strong>中国文学</strong><small>从诗经到现当代</small></div><ArrowRightOutlined /></Link>
          </div>
        )}
        <span className="m3-canvas-note">A LIBRARY FOR THE CURIOUS</span>
      </div>
    </section>
  );
}
