import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { getAllPosts } from '@/lib/posts';
import { getCanonicalPostPath } from '@/lib/book-registry';
import { DIVISIONS, SUBLIBRARIES, groupByPinyin } from '@/lib/library';
import { firstLetter } from '@/lib/pinyin';

export const metadata: Metadata = pageMetadata({
  title: '总索引',
  description: '全部馆藏按标题首字拼音 A–Z 排列，可按分馆筛选。',
  path: '/catalog/',
});

export default function IndexPage() {
  const posts = getAllPosts();

  const groupsByDivision = DIVISIONS.map((d) => {
    const list = posts.filter((p) => SUBLIBRARIES[p.category]?.division === d.id);
    return { division: d, groups: groupByPinyin(list, firstLetter), total: list.length };
  });

  const allGroups = groupByPinyin(posts, firstLetter);
  // 每个字母指向它第一次出现的分组锚点
  const letterAnchor = new Map<string, string>();
  for (const { division, groups } of groupsByDivision) {
    for (const g of groups) {
      if (!letterAnchor.has(g.letter)) {
        letterAnchor.set(g.letter, `all-${division.id}-${g.letter}`);
      }
    }
  }

  return (
    <div className="container collection-page">
      <header className="page-head">
        <h1>总索引</h1>
        <p>
          共 {posts.length} 件馆藏，按标题首字的拼音首字母排列。可按分馆查看，或直接用浏览器查找（Ctrl / ⌘ + F）。
        </p>
      </header>

      <div className="index-letters" aria-label="按首字母跳转">
        {allGroups.map((g) => (
          <a key={g.letter} href={`#${letterAnchor.get(g.letter)}`} className="index-letter">
            {g.letter}
          </a>
        ))}
      </div>

      {groupsByDivision.map(({ division, groups, total }) => (
        <section key={division.id} className="index-division">
          <div className="index-division-head">
            <h2>
              <Link href={`/library/${division.id}/`}>{division.name}</Link>
            </h2>
            <span className="index-division-count">{total} 件</span>
          </div>

          {groups.map((g) => (
            <section key={g.letter} id={`all-${division.id}-${g.letter}`} className="index-group">
              <div className="index-group-letter">{g.letter}</div>
              <ul className="index-list">
                {g.posts.map((p) => (
                  <li key={p.slug} className="index-item">
                    <Link href={getCanonicalPostPath(p.slug)} className="index-link">
                      {p.title}
                    </Link>
                    <span className="index-cat">
                      <Link href={`/library/${division.id}/${encodeURIComponent(p.category)}/`}>
                        {p.category}
                      </Link>
                    </span>
                    <span className="index-date">{p.date}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
      ))}

      <div className="sublib-foot">
        <Link href="/library/">按分馆浏览</Link>
        <span className="sep">·</span>
        <Link href="/paths/">阅读路径</Link>
        <span className="sep">·</span>
        <Link href="/archive/">按时间归档</Link>
      </div>
    </div>
  );
}
