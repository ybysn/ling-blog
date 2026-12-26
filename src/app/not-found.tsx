import React from 'react';
import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="not-found">
      <div className="not-found-code">404</div>
      <h1 style={{ marginTop: 16 }}>页面不存在</h1>
      <p style={{ color: 'var(--text-secondary)', marginBottom: 24 }}>
        你访问的条目可能已被移动或删除。可以从分馆、总索引或阅读路径重新查找。
      </p>
      <Link
        href="/"
        style={{
          padding: '10px 22px',
          borderRadius: 10,
          background: 'var(--brand)',
          color: 'var(--brand-contrast)',
          fontWeight: 600,
        }}
      >
        返回首页
      </Link>
    </div>
  );
}
