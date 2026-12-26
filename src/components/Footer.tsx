import React from 'react';
import Link from 'next/link';
import { SITE, NAV } from '@/lib/site';

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div>
          <strong style={{ color: 'var(--text-secondary)' }}>{SITE.name}</strong> · {SITE.title}
          <div style={{ marginTop: 4 }}>一座按学科组织的个人图书馆 · 用 Next.js 与 Ant Design 构建 · 内容以 Markdown 维护</div>
        </div>
        <nav aria-label="页脚导航" style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          {NAV.map((item) => (
            <Link key={item.key} href={item.href}>
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
