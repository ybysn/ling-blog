'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { taxonomySlug } from '@/lib/taxonomy';

interface TagItem {
  name: string;
  count: number;
}

export default function TagBrowser({ tags }: { tags: TagItem[] }) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase('zh-CN');
    return keyword ? tags.filter((tag) => tag.name.toLocaleLowerCase('zh-CN').includes(keyword)) : tags;
  }, [query, tags]);

  return (
    <div className="tag-browser">
      <div className="tag-browser-tools">
        <input
          className="tag-filter"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="筛选标签"
          aria-label="筛选标签"
          autoComplete="off"
        />
        <span className="tag-filter-count" role="status" aria-live="polite">
          {filtered.length} / {tags.length} 个标签
        </span>
      </div>
      {filtered.length > 0 ? (
        <div className="tag-cloud">
          {filtered.map((tag) => (
            <Link key={tag.name} href={`/tags/${taxonomySlug(tag.name)}/`}>
              {tag.name}<span className="count">{tag.count}</span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="tag-empty">没有匹配的标签。可尝试缩短关键词，或使用站内搜索检索正文。</p>
      )}
    </div>
  );
}
