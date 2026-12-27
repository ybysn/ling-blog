import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAllCategories, getPostsByCategory } from '@/lib/posts';
import PostCard from '@/components/PostCard';
import { pageMetadata } from '@/lib/metadata';
import { taxonomySlug } from '@/lib/taxonomy';

export function generateStaticParams() {
  return getAllCategories().map((c) => ({ name: c.name }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: { name: string } }) {
  const name = decodeURIComponent(params.name);
  const posts = getPostsByCategory(name);
  return pageMetadata({
    title: `分类：${name}`,
    description: `${name} 子馆下的 ${posts.length} 件馆藏`,
    path: `/categories/${taxonomySlug(name)}/`,
  });
}

export default function CategoryDetailPage({ params }: { params: { name: string } }) {
  const name = decodeURIComponent(params.name);
  const posts = getPostsByCategory(name);
  if (!posts.length) notFound();

  return (
    <div className="container collection-page">
      <header className="page-head">
        <div style={{ marginBottom: 14, fontSize: 14 }}>
          <Link href="/categories/" style={{ color: 'var(--text-secondary)' }}>
            ← 全部分类
          </Link>
        </div>
        <h1>{name}</h1>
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
