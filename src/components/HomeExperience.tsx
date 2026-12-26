'use client';

import React, { useRef } from 'react';
import Link from 'next/link';
import { ArrowRightOutlined, SearchOutlined } from '@ant-design/icons';
import type { Book } from '@/lib/books';
import BookCover from './BookCover';

export default function HomeExperience({ book }: { book: Book }) {
  const sceneRef = useRef<HTMLDivElement>(null);

  function move(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch' || !window.matchMedia('(pointer: fine)').matches) return;
    const root = sceneRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    root.style.setProperty('--scene-x', `${x * 12}deg`);
    root.style.setProperty('--scene-y', `${y * -9}deg`);
  }

  function reset() {
    sceneRef.current?.style.setProperty('--scene-x', '0deg');
    sceneRef.current?.style.setProperty('--scene-y', '0deg');
  }

  return (
    <section className="midnight-hero" onPointerMove={move} onPointerLeave={reset} ref={sceneRef}>
      <div className="midnight-atmosphere" aria-hidden="true">
        <div className="midnight-grid" />
        <div className="midnight-orbit orbit-one" />
        <div className="midnight-orbit orbit-two" />
        <span className="midnight-coordinate coordinate-one">01 / FOUNDATIONS</span>
        <span className="midnight-coordinate coordinate-two">30.2741° N · 120.1551° E</span>
      </div>

      <div className="midnight-hero-inner">
        <div className="midnight-copy">
          <div className="midnight-eyebrow"><span /> LING LIBRARY <i>EST. 2026</i></div>
          <h1>不止阅读。<br /><em>进入知识。</em></h1>
          <p>一座关于计算机科学与中国文学的个人图书馆。<br />从一条索引，到一本完整的书。</p>
          <div className="midnight-actions">
            <Link href="/library/" className="midnight-primary">进入图书馆 <ArrowRightOutlined /></Link>
            <button type="button" className="midnight-search" onClick={() => window.dispatchEvent(new Event('ling:open-search'))}>
              <SearchOutlined /> 检索馆藏 <kbd>⌘ K</kbd>
            </button>
          </div>
          <div className="midnight-footnote"><span>CURATED KNOWLEDGE</span><span>OPEN TO THE CURIOUS</span></div>
        </div>

        <div className="midnight-scene">
          <div className="midnight-scene-glow" aria-hidden="true" />
          <div className="midnight-book-stage">
            <Link href={`/books/${book.slug}/`} className="midnight-book-link" aria-label="打开《数据结构与算法》">
              <BookCover book={book} className="edition-book-hero" />
            </Link>
          </div>
          <div className="midnight-shelf" aria-hidden="true"><span>COLLECTION 001</span><i /><span>COMPUTER SCIENCE</span></div>
          <Link href={`/books/${book.slug}/`} className="midnight-featured">
            <span className="midnight-featured-label">本期馆藏 / 001</span>
            <strong>{book.title}</strong>
            <span>{book.parts.length} 部 · 完整教材路径 <ArrowRightOutlined /></span>
          </Link>
        </div>
      </div>

      <div className="midnight-bottom"><span>SCROLL TO EXPLORE</span><i /><span>向下探索</span></div>
    </section>
  );
}
