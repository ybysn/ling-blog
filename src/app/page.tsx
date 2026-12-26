import React from 'react';
import Link from 'next/link';
import { ArrowRightOutlined, CalendarOutlined, ClockCircleOutlined } from '@ant-design/icons';
import { getAllCategories, getAllPosts, getAllTags, getStats } from '@/lib/posts';
import { DIVISIONS, SUBLIBRARIES, getDivisionPosts } from '@/lib/library';
import { getAllPaths } from '@/lib/paths';
import { getAllBooks } from '@/lib/book-registry';
import { getChapterCount } from '@/lib/books';
import PostCard from '@/components/PostCard';
import { SITE } from '@/lib/site';

export default function HomePage() {
  const posts = getAllPosts();
  const categories = getAllCategories();
  const tags = getAllTags();
  const stats = getStats();
  const latest = posts.slice(0, 6);
  const paths = getAllPaths();
  const books = getAllBooks();

  const divisions = DIVISIONS.map((d) => {
    const list = getDivisionPosts(posts, d.id);
    const subs = d.shelves
      .flatMap((s) => s.categories)
      .map((c) => ({ name: c, count: list.filter((p) => p.category === c).length }));
    return { division: d, total: list.length, subs };
  });

  return (
    <div className="container">
      {/* 馆藏首页 Hero */}
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-eyebrow">
            <span>计算机科学 · 中国文学</span>
          </div>
          <h1 className="hero-title">
            一座可以随时查阅的
            <br />
            <span className="accent">个人图书馆</span>
          </h1>
          <p className="hero-desc">{SITE.description}</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <Link
              href="/library/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 22px',
                borderRadius: 10,
                background: 'var(--brand)',
                color: 'var(--brand-contrast)',
                fontWeight: 600,
                fontSize: 15,
              }}
            >
              进入分馆 <ArrowRightOutlined />
            </Link>
            <Link
              href="/catalog/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 22px',
                borderRadius: 10,
                border: '1px solid var(--border-strong)',
                color: 'var(--text)',
                fontWeight: 600,
                fontSize: 15,
              }}
            >
              总索引 A–Z
            </Link>
            <Link
              href="/paths/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 22px',
                borderRadius: 10,
                border: '1px solid var(--border-strong)',
                color: 'var(--text)',
                fontWeight: 600,
                fontSize: 15,
              }}
            >
              阅读路径
            </Link>
          </div>

          <div className="hero-stats">
            <div>
              <div className="hero-stat-num">{stats.posts}</div>
              <div className="hero-stat-label">件馆藏</div>
            </div>
            <div>
              <div className="hero-stat-num">{DIVISIONS.length}</div>
              <div className="hero-stat-label">个分馆</div>
            </div>
            <div>
              <div className="hero-stat-num">{stats.categories}</div>
              <div className="hero-stat-label">个子馆</div>
            </div>
            <div>
              <div className="hero-stat-num">{paths.length}</div>
              <div className="hero-stat-label">条阅读路径</div>
            </div>
          </div>
        </div>
      </section>

      {/* 馆藏书籍 */}
      <section className="section">
        <div className="section-head">
          <h2 className="section-title">馆藏书籍</h2>
          <Link href="/books/" className="section-more">
            全部书目 <ArrowRightOutlined />
          </Link>
        </div>
        <div className="book-shelf">
          {books.map((b) => (
            <Link key={b.slug} href={`/books/${b.slug}/`} className="book-card">
              <div className="book-spine">
                <span className="book-spine-title">{b.title}</span>
                <span className="book-spine-sub">凌 · 图书馆</span>
              </div>
              <div className="book-card-body">
                <h3 className="book-card-title">{b.title}</h3>
                <p className="book-card-sub">{b.subtitle}</p>
                <div className="book-card-meta">
                  {b.parts.length} 部 · {getChapterCount(b)} 章
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 分馆入口 */}
      <section className="section">
        <div className="section-head">
          <h2 className="section-title">分馆</h2>
          <Link href="/library/" className="section-more">
            全部分馆 <ArrowRightOutlined />
          </Link>
        </div>
        <div className="division-grid">
          {divisions.map(({ division, total, subs }) => (
            <div key={division.id} className="division-card">
              <div className="division-card-head">
                <div>
                  <h2 className="division-card-name">{division.name}</h2>
                  <p className="division-card-desc">{division.description}</p>
                </div>
                <div className="division-card-count">
                  <span className="division-card-num">{total}</span>
                  <span className="division-card-unit">件馆藏</span>
                </div>
              </div>
              <div className="division-subs">
                {subs.map((s) => (
                  <Link
                    key={s.name}
                    href={`/library/${division.id}/${encodeURIComponent(s.name)}/`}
                    className="division-sub"
                  >
                    <span>{s.name}</span>
                    <span className="count">{s.count}</span>
                  </Link>
                ))}
              </div>
              <Link href={`/library/${division.id}/`} className="division-more">
                进入{division.name}分馆 <ArrowRightOutlined />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* 阅读路径 */}
      <section className="section">
        <div className="section-head">
          <h2 className="section-title">阅读路径</h2>
          <Link href="/paths/" className="section-more">
            全部路径 <ArrowRightOutlined />
          </Link>
        </div>
        <div className="path-grid">
          {paths.slice(0, 4).map(({ path, stages, total }) => (
            <Link key={path.slug} href={`/paths/${path.slug}/`} className="path-card">
              <div className="path-card-top">
                <span className="path-card-level">{path.level}</span>
                <span className="path-card-total">
                  {stages.length} 个阶段 · {total} 件
                </span>
              </div>
              <h3 className="path-card-title">{path.title}</h3>
              <p className="path-card-sub">{path.subtitle}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* 新入藏 + 侧栏 */}
      <div className="home-grid section">
        <div>
          <div className="section-head">
            <h2 className="section-title">新入藏</h2>
            <Link href="/archive/" className="section-more">
              按时间查看 <ArrowRightOutlined />
            </Link>
          </div>
          <div className="post-card-list">
            {latest.map((post) => (
              <PostCard key={post.slug} post={post} />
            ))}
          </div>
        </div>

        <aside>
          <div className="side-card">
            <h3 className="side-card-title">关于本馆</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.75 }}>
              这里按学科收藏计算机科学与文学两类知识：每条目独立成篇、注明出处，并可用分馆、总索引与阅读路径三种方式查找。
            </p>
            <Link href="/about/" style={{ display: 'inline-block', marginTop: 12, fontSize: 14 }}>
              了解更多 →
            </Link>
          </div>

          <div className="side-card">
            <h3 className="side-card-title">子馆</h3>
            {categories.slice(0, 12).map((c) => (
              <Link
                key={c.name}
                href={`/library/${SUBLIBRARIES[c.name]?.division ?? 'computer'}/${encodeURIComponent(c.name)}/`}
                className="side-link"
              >
                <span className="side-link-title">{c.name}</span>
                <span className="count">{c.count}</span>
              </Link>
            ))}
          </div>

          <div className="side-card">
            <h3 className="side-card-title">索引</h3>
            <Link href="/catalog/" className="side-link">
              <span className="side-link-title">总索引（按拼音 A–Z）</span>
            </Link>
            <Link href="/archive/" className="side-link">
              <span className="side-link-title">按时间归档</span>
            </Link>
            <Link href="/tags/" className="side-link">
              <span className="side-link-title">标签</span>
              <span className="count">{tags.length}</span>
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
