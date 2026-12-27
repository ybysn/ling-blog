import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Tag } from 'antd';
import { getAllPosts, getPostsByCategory } from '@/lib/posts';
import { getCanonicalPostPath } from '@/lib/book-registry';
import { DIVISIONS, SUBLIBRARIES, getDivision } from '@/lib/library';
import { firstLetter } from '@/lib/pinyin';
import { pageMetadata } from '@/lib/metadata';

export function generateStaticParams() {
  const posts = getAllPosts();
  const cats = [...new Set(posts.map((p) => p.category))];
  const params: { division: string; category: string }[] = [];
  for (const c of cats) {
    const sub = SUBLIBRARIES[c];
    if (sub) params.push({ division: sub.division, category: c });
  }
  return params;
}

export const dynamicParams = false;

export async function generateMetadata({
  params,
}: {
  params: { division: string; category: string };
}) {
  const category = decodeURIComponent(params.category);
  const posts = getPostsByCategory(category);
  return pageMetadata({
    title: `${category} · ${getDivision(params.division)?.name ?? ''}分馆`,
    description: `${category} 子馆共 ${posts.length} 件馆藏。${SUBLIBRARIES[category]?.description ?? ''}`,
    path: `/library/${params.division}/${encodeURIComponent(category)}/`,
  });
}

export default function SubLibraryPage({
  params,
}: {
  params: { division: string; category: string };
}) {
  const category = decodeURIComponent(params.category);
  const division = getDivision(params.division);
  const sub = SUBLIBRARIES[category];
  const posts = getPostsByCategory(category);
  if (!division || !sub || !posts.length) notFound();

  const sorted = [...posts].sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
  const letterMap = new Map<string, typeof posts>();
  for (const p of sorted) {
    const l = firstLetter(p.title);
    const list = letterMap.get(l) ?? [];
    list.push(p);
    letterMap.set(l, list);
  }
  const letters = [...letterMap.keys()].sort((a, b) => (a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b)));

  return (
    <div className="container collection-page">
      <header className="page-head">
        <div className="crumb">
          <Link href="/library/">分馆</Link>
          <span>/</span>
          <Link href={`/library/${division.id}/`}>{division.name}</Link>
        </div>
        <h1>{category}</h1>
        <p>
          {sub.description} 共 {posts.length} 件馆藏。
        </p>
      </header>

      <div className="index-letters" aria-label="按首字拼音跳转">
        {letters.map((l) => (
          <a key={l} href={`#letter-${l}`} className="index-letter">
            {l}
          </a>
        ))}
      </div>

      {letters.map((l) => (
        <section key={l} id={`letter-${l}`} className="index-group">
          <div className="index-group-letter">{l}</div>
          <ul className="index-list">
            {letterMap.get(l)!.map((p) => (
              <li key={p.slug} className="index-item">
                <Link href={getCanonicalPostPath(p.slug)} className="index-link">
                  {p.title}
                </Link>
                {p.tags.length > 0 && (
                  <span className="index-tags">
                    {p.tags.slice(0, 3).map((t) => (
                      <Tag key={t} style={{ marginInlineEnd: 0 }}>
                        {t}
                      </Tag>
                    ))}
                  </span>
                )}
                <span className="index-date">{p.date}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <div className="sublib-foot">
        <Link href={`/library/${division.id}/`}>← 返回{division.name}分馆</Link>
        <span className="sep">·</span>
        <Link href="/paths/">按阅读路径浏览</Link>
      </div>
    </div>
  );
}
