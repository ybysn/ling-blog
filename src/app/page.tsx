import React from 'react';
import Link from 'next/link';
import { ArrowRightOutlined } from '@ant-design/icons';
import { getAllPosts } from '@/lib/posts';
import { DIVISIONS } from '@/lib/library';
import { getAllPaths } from '@/lib/paths';
import { getAllBooks, getCanonicalPostPath } from '@/lib/book-registry';
import { getChapterCount } from '@/lib/books';
import BookCover from '@/components/BookCover';
import HomeExperience from '@/components/HomeExperience';

export default function HomePage() {
  const posts = getAllPosts();
  const latest = posts.slice(0, 3);
  const paths = getAllPaths();
  const books = getAllBooks();
  const book = books[0];
  const stats = {
    volumes: book ? book.parts.length : 0,
    chapters: book ? getChapterCount(book) : 0,
    posts: posts.length,
    divisions: DIVISIONS.length,
    paths: paths.length,
  };

  return (
    <div className="home-experience">
      {book && <HomeExperience book={book} stats={stats} />}

      <div className="container home-body">
        {book && (
          <section className="home-volume section">
            <div className="section-head">
              <div><span className="home-section-kicker">THE FIRST VOLUME</span><h2 className="section-title">从一本书开始</h2></div>
              <Link href="/books/" className="section-more">浏览书目 <ArrowRightOutlined /></Link>
            </div>
            <div className="home-volume-panel">
              <Link href={`/books/${book.slug}/`} className="home-volume-cover"><BookCover book={book} /></Link>
              <div className="home-volume-copy">
                <span className="home-volume-number">VOL. 001 / COMPUTER SCIENCE</span>
                <h3>{book.title}</h3>
                <p>{book.subtitle}</p>
                <div className="home-volume-parts">
                  {book.parts.map((part, index) => <span key={part.title}><i>{String(index + 1).padStart(2, '0')}</i>{part.title.replace(/^第.部分\s*/, '')}</span>)}
                </div>
                <Link href={`/books/${book.slug}/`} className="m3-button m3-button-filled">打开本书 <ArrowRightOutlined /></Link>
                <small>{book.parts.length} 部 · {getChapterCount(book)} 章 · 以经典教材为骨架的原创知识路径</small>
              </div>
            </div>
          </section>
        )}

        <section className="section home-divisions">
          <div className="section-head">
            <div><span className="home-section-kicker">TWO WORLDS, ONE LIBRARY</span><h2 className="section-title">两个世界，一座图书馆</h2></div>
            <Link href="/library/" className="section-more">查看全部分馆 <ArrowRightOutlined /></Link>
          </div>
          <div className="home-division-grid">
            {DIVISIONS.map((division, index) => (
              <Link href={`/library/${division.id}/`} key={division.id} className={`home-division home-division-${division.id}`}>
                <span className="home-division-index">0{index + 1}</span>
                <div><span className="home-division-en">{division.id === 'computer' ? 'COMPUTER SCIENCE' : 'CHINESE LITERATURE'}</span><h3>{division.name}</h3><p>{division.description}</p></div>
                <span className="m3-card-arrow"><ArrowRightOutlined /></span>
              </Link>
            ))}
          </div>
        </section>

        <section className="section home-paths">
          <div className="section-head">
            <div><span className="home-section-kicker">FOLLOW YOUR CURIOSITY</span><h2 className="section-title">不必独自寻找顺序</h2></div>
            <Link href="/paths/" className="section-more">全部阅读路径 <ArrowRightOutlined /></Link>
          </div>
          <div className="home-path-grid">
            {paths.slice(0, 3).map(({ path, stages, total }, index) => (
              <Link key={path.slug} href={`/paths/${path.slug}/`} className={`home-path-card path-color-${index + 1}`}>
                <div><span>PATH 0{index + 1}</span><span className="m3-tonal-chip">{path.level}</span></div>
                <h3>{path.title}</h3><p>{path.subtitle}</p>
                <footer>{stages.length} 个阶段 · {total} 件馆藏 <ArrowRightOutlined /></footer>
              </Link>
            ))}
          </div>
        </section>

        <section className="section home-latest">
          <div className="section-head">
            <div><span className="home-section-kicker">RECENTLY SHELVED</span><h2 className="section-title">新入藏</h2></div>
            <Link href="/archive/" className="section-more">按时间查看 <ArrowRightOutlined /></Link>
          </div>
          <div className="m3-latest-list">
            {latest.map((post, index) => (
              <Link href={getCanonicalPostPath(post.slug)} key={post.slug} className="m3-latest-item">
                <span className="m3-latest-number">0{index + 1}</span>
                <div><span>{post.category}</span><h3>{post.title}</h3><p>{post.description}</p></div>
                <span className="m3-latest-time">{post.readingTime} 分钟</span>
                <span className="m3-card-arrow"><ArrowRightOutlined /></span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
