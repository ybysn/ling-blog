import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAllTags, getPostsByTag } from '@/lib/posts';
import PostCard from '@/components/PostCard';
import { pageMetadata } from '@/lib/metadata';
import { taxonomyName, taxonomySlug } from '@/lib/taxonomy';

export function generateStaticParams() {
  return getAllTags().map((t) => ({ tag: /[#/]/.test(t.name) ? taxonomySlug(t.name) : t.name }));
}

export const dynamicParams = false;

function resolveTag(slug: string) {
  return taxonomyName(slug, getAllTags().map((tag) => tag.name));
}

export async function generateMetadata({ params }: { params: { tag: string } }) {
  const tag = resolveTag(params.tag);
  const posts = getPostsByTag(tag);
  return pageMetadata({
    title: `标签：${tag}`,
    description: `标签「${tag}」下的 ${posts.length} 件馆藏`,
    path: `/tags/${taxonomySlug(tag)}/`,
  });
}

export default function TagDetailPage({ params }: { params: { tag: string } }) {
  const tag = resolveTag(params.tag);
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
