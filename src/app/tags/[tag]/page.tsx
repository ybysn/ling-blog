import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAllTags, getPostsByTag } from '@/lib/posts';
import PostCard from '@/components/PostCard';

export function generateStaticParams() {
  return getAllTags().map((t) => ({ tag: t.name }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: { tag: string } }) {
  const tag = decodeURIComponent(params.tag);
  const posts = getPostsByTag(tag);
  return {
    title: `标签：${tag}`,
    description: `标签「${tag}」下的 ${posts.length} 件馆藏`,
  };
}

export default function TagDetailPage({ params }: { params: { tag: string } }) {
  const tag = decodeURIComponent(params.tag);
  const posts = getPostsByTag(tag);
  if (!posts.length) notFound();

  return (
    <div className="container collection-page">
      <header className="page-head">
        <div style={{ marginBottom: 14, fontSize: 14 }}>
          <Link href="/tags/" style={{ color: 'var(--text-secondary)' }}>
            ← 全部标签
          </Link>
        </div>
        <h1>#{tag}</h1>
        <p>共 {posts.length} 件馆藏</p>
      </header>

      <div className="post-card-list" style={{ maxWidth: 820 }}>
        {posts.map((post) => (
          <PostCard key={post.slug} post={post} />
        ))}
      </div>
    </div>
  );
}
