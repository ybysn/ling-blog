import React from 'react';
import Link from 'next/link';
import { Tag } from 'antd';
import { CalendarOutlined, ClockCircleOutlined, FolderOutlined } from '@ant-design/icons';
import type { PostMeta } from '@/lib/posts';
import { getCanonicalPostPath } from '@/lib/book-registry';

export default function PostCard({ post, showTags = true }: { post: PostMeta; showTags?: boolean }) {
  return (
    <Link href={getCanonicalPostPath(post.slug)} className="post-card">
      <h3 className="post-card-title">{post.title}</h3>
      {post.description && <p className="post-card-desc">{post.description}</p>}
      <div className="post-card-meta">
        <span><CalendarOutlined /> {post.date}</span>
        <span className="dot" />
        <span><ClockCircleOutlined /> 约 {post.readingTime} 分钟</span>
        <span className="dot" />
        <span><FolderOutlined /> {post.category}</span>
      </div>
      {showTags && post.tags.length > 0 && (
        <div className="post-card-tags">
          {post.tags.slice(0, 4).map((tag) => (
            <Tag key={tag} style={{ marginInlineEnd: 0 }}>{tag}</Tag>
          ))}
        </div>
      )}
    </Link>
  );
}
