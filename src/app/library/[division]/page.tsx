import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAllPosts } from '@/lib/posts';
import {
  DIVISIONS,
  SUBLIBRARIES,
  getDivision,
  getDivisionPosts,
} from '@/lib/library';
import { pageMetadata } from '@/lib/metadata';

export function generateStaticParams() {
  return DIVISIONS.map((d) => ({ division: d.id }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: { division: string } }) {
  const division = getDivision(params.division);
  if (!division) return {};
  return pageMetadata({
    title: `${division.name}分馆`,
    description: division.description,
    path: `/library/${division.id}/`,
  });
}

export default function DivisionPage({ params }: { params: { division: string } }) {
  const division = getDivision(params.division);
  if (!division) notFound();

  const posts = getDivisionPosts(getAllPosts(), division.id);

  return (
    <div className="container collection-page">
      <header className="page-head">
        <div className="crumb">
          <Link href="/library/">← 全部分馆</Link>
        </div>
        <h1>{division.name}分馆</h1>
        <p>
          {division.description} 共 {posts.length} 件馆藏。
        </p>
      </header>

      {division.shelves.map((shelf) => (
        <section key={shelf.name} className="shelf-block">
          <h2 className="shelf-block-name">{shelf.name}</h2>
          <div className="tax-grid">
            {shelf.categories.map((c) => {
              const list = posts.filter((p) => p.category === c);
              return (
                <Link
                  key={c}
                  href={`/library/${division.id}/${encodeURIComponent(c)}/`}
                  className="tax-card"
                >
                  <div className="tax-card-name">
                    <span>{c}</span>
                    <span className="tax-card-count">{list.length} 件</span>
                  </div>
                  <div className="tax-card-desc">{SUBLIBRARIES[c]?.description ?? ''}</div>
                  <div className="tax-card-recent">
                    最近：{list.slice(0, 3).map((p) => p.title).join(' / ')}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
