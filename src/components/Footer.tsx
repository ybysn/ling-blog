import React from 'react';
import Link from 'next/link';
import { SITE, NAV } from '@/lib/site';

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <strong className="site-footer-title">{SITE.title}</strong>
          <span className="site-footer-note">一座按学科组织的个人图书馆<br />用 Next.js 与 Ant Design 构建 · 内容以 Markdown 维护</span>
        </div>
        <nav aria-label="页脚导航">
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
