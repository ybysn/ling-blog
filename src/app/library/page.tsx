import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { ArrowRightOutlined } from '@ant-design/icons';
import { getAllPosts, getStats } from '@/lib/posts';
import { DIVISIONS, SUBLIBRARIES, getDivisionPosts } from '@/lib/library';

export const metadata: Metadata = pageMetadata({
  title: '分馆',
  description: '按学科浏览全部馆藏：计算机科学与中国文学两个分馆。',
  path: '/library/',
});

export default function LibraryPage() {
  const posts = getAllPosts();
  const stats = getStats();

  const divisions = DIVISIONS.map((d) => {
    const list = getDivisionPosts(posts, d.id);
    const categories = d.shelves.flatMap((s) => s.categories);
    const subCounts = categories.map((c) => ({
      name: c,
      count: list.filter((p) => p.category === c).length,
      description: SUBLIBRARIES[c]?.description ?? '',
    }));
    return { division: d, total: list.length, subCounts };
  });

  return (
    <div className="container collection-page">
      <header className="page-head">
        <h1>分馆</h1>
        <p>
          共 {stats.posts} 件馆藏，分 {DIVISIONS.length} 个分馆、{stats.categories} 个子馆。
          每个分馆按书架组织，点击子馆进入完整条目列表。
        </p>
      </header>

      <div className="division-list">
        {divisions.map(({ division, total, subCounts }) => (
          <section key={division.id} className="division-card">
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

            <div className="division-shelves">
              {division.shelves.map((shelf) => (
                <div key={shelf.name} className="shelf-row">
                  <div className="shelf-name">{shelf.name}</div>
                  <div className="shelf-subs">
                    {shelf.categories.map((c) => {
                      const item = subCounts.find((s) => s.name === c);
                      return (
                        <Link
                          key={c}
                          href={`/library/${division.id}/${encodeURIComponent(c)}/`}
                          className="sub-card"
                        >
                          <span className="sub-card-name">{c}</span>
                          <span className="sub-card-count">{item?.count ?? 0}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <Link href={`/library/${division.id}/`} className="division-more">
              进入{division.name}分馆 <ArrowRightOutlined />
            </Link>
          </section>
        ))}
      </div>
    </div>
  );
}
