import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { getAllPosts, groupByYear } from '@/lib/posts';
import { getCanonicalPostPath } from '@/lib/book-registry';

export const metadata: Metadata = pageMetadata({
  title: '归档',
  description: '按年份浏览全部文章',
  path: '/archive/',
});

export default function ArchivePage() {
  const posts = getAllPosts();
  const groups = groupByYear(posts);

  return (
    <div className="container collection-page">
      <header className="page-head">
        <h1>归档</h1>
        <p>共 {posts.length} 件馆藏，按入藏年份整理。</p>
      </header>

      {groups.map((group) => (
        <section key={group.year}>
          <div className="archive-year">
            <span className="archive-year-num">{group.year}</span>
            <span className="archive-year-count">{group.posts.length} 件</span>
          </div>
          <ul className="archive-list">
            {group.posts.map((post) => (
              <li key={post.slug} className="archive-item">
                <span className="archive-date">{post.date.slice(5)}</span>
                <Link href={getCanonicalPostPath(post.slug)} className="archive-link">
                  {post.title}
                </Link>
                <span className="archive-cat">{post.category}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
