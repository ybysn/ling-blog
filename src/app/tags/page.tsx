import React from 'react';
import TagBrowser from '@/components/TagBrowser';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { getAllTags } from '@/lib/posts';

export const metadata: Metadata = pageMetadata({
  title: '标签',
  description: '按标签浏览全部文章',
  path: '/tags/',
});

export default function TagsPage() {
  const tags = getAllTags();

  return (
    <div className="container collection-page">
      <header className="page-head">
        <h1>标签</h1>
        <p>共 {tags.length} 个标签，数字表示该标签下的文章数。</p>
      </header>

      <TagBrowser tags={tags} />
    </div>
  );
}
