import React from 'react';
import Link from 'next/link';
import { ArrowRightOutlined } from '@ant-design/icons';
import { getAllPosts, getStats } from '@/lib/posts';
import { DIVISIONS } from '@/lib/library';
import { getAllPaths } from '@/lib/paths';
import { getAllBooks } from '@/lib/book-registry';
import { getChapterCount } from '@/lib/books';
import PostCard from '@/components/PostCard';
import BookCover from '@/components/BookCover';
import HomeExperience from '@/components/HomeExperience';

export default function HomePage() {
  const posts = getAllPosts();
  const stats = getStats();
  const latest = posts.slice(0, 3);
  const paths = getAllPaths();
  const book = getAllBooks()[0];

  return (
    <div className="home-experience">
      {book && <HomeExperience book={book} />}

      <section className="collection-index" aria-label="馆藏概况">
        <div><span>馆藏条目</span><strong>{stats.posts}</strong><small>ENTRIES</small></div>
        <div><span>学科分馆</span><strong>{DIVISIONS.length}</strong><small>DIVISIONS</small></div>
        <div><span>主题子馆</span><strong>{stats.categories}</strong><small>COLLECTIONS</small></div>
        <div><span>阅读路径</span><strong>{paths.length}</strong><small>READING PATHS</small></div>
        <p>知识不是散落的文章，<br />而是一张可以被走入的地图。</p>
      </section>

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
                <Link href={`/books/${book.slug}/`} className="home-volume-link">打开本书 <ArrowRightOutlined /></Link>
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
                <ArrowRightOutlined />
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
              <Link key={path.slug} href={`/paths/${path.slug}/`} className="home-path-card">
                <div><span>PATH 0{index + 1}</span><span>{path.level}</span></div>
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
          <div className="post-card-list">{latest.map((post) => <PostCard key={post.slug} post={post} />)}</div>
        </section>
      </div>
    </div>
  );
}
