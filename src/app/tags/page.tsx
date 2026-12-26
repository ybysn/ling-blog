import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getAllTags } from '@/lib/posts';

export const metadata: Metadata = {
  title: '标签',
  description: '按标签浏览全部文章',
};

export default function TagsPage() {
  const tags = getAllTags();

  return (
    <div className="container">
      <header className="page-head">
        <h1>标签</h1>
        <p>共 {tags.length} 个标签，数字表示该标签下的文章数。</p>
      </header>

      <div className="tag-cloud" style={{ maxWidth: 900 }}>
        {tags.map((t) => (
          <Link key={t.name} href={`/tags/${encodeURIComponent(t.name)}/`}>
            {t.name}
            <span className="count">{t.count}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
