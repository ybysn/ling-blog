'use client';

import React, { useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button, Drawer, Input, Modal, Empty, Tag, Tooltip } from 'antd';
import {
  SearchOutlined,
  MenuOutlined,
  BulbOutlined,
  BulbFilled,
  CloseOutlined,
} from '@ant-design/icons';
import { NAV, SITE } from '@/lib/site';
import { useThemeMode } from './Providers';

interface SearchHit {
  slug: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  aliases?: string[];
  date: string;
  body: string;
}

export default function Header() {
  const pathname = usePathname();
  const { mode, toggle } = useThemeMode();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState<SearchHit[] | null>(null);
  const [activeResult, setActiveResult] = useState(-1);
  const searchId = useId().replace(/:/g, '');
  const listboxId = `search-results-${searchId}`;

  const isActive = (href: string) => {
    const clean = pathname?.replace(/\/$/, '') || '/';
    const target = href.replace(/\/$/, '') || '/';
    if (target === '/') return clean === '' || clean === '/';
    return clean === target || clean.startsWith(target + '/');
  };

  const openSearch = useCallback(async () => {
    setSearchOpen(true);
    if (!index) {
      try {
        const res = await fetch('/search-index.json');
        setIndex(await res.json());
      } catch {
        setIndex([]);
      }
    }
  }, [index]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        void openSearch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('ling:open-search', openSearch);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('ling:open-search', openSearch);
    };
  }, [openSearch]);

  const q = query.trim().toLowerCase();
  useEffect(() => setActiveResult(-1), [q]);
  const results = !q || !index ? [] : index
    .map((item) => {
      const haystack = `${item.title} ${item.description} ${item.tags.join(' ')} ${(item.aliases ?? []).join(' ')} ${item.category} ${item.body}`.toLowerCase();
      let score = 0;
      if (item.title.toLowerCase().includes(q)) score += 10;
      if (item.description.toLowerCase().includes(q)) score += 5;
      if (item.tags.some((t) => t.toLowerCase().includes(q))) score += 6;
      if (item.category.toLowerCase().includes(q)) score += 3;
      if (item.body.toLowerCase().includes(q)) score += 1;
      return { item, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((r) => r.item);

  const handleSearchKeys = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = activeResult < 0
        ? (event.key === 'ArrowDown' ? 0 : results.length - 1)
        : (activeResult + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      setActiveResult(next);
      document.getElementById(`${listboxId}-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && activeResult >= 0) {
      event.preventDefault();
      document.getElementById(`${listboxId}-${activeResult}`)?.click();
    }
  };

  const openResult = () => {
    setSearchOpen(false);
    setQuery('');
    setActiveResult(-1);
  };

  return (
    <>
      <header className="site-header">
        <div className="site-header-inner">
          <Link href="/" className="site-logo" aria-label={SITE.name}>
            <span className="site-logo-mark">凌</span>
            <span>{SITE.name}</span>
          </Link>

          <nav className="site-nav" aria-label="主导航">
            {NAV.map((item) => (
              <Link key={item.key} href={item.href} className={isActive(item.href) ? 'active' : ''}>
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="site-header-actions">
            <Tooltip title="搜索（Ctrl / ⌘ + K）">
              <Button type="text" icon={<SearchOutlined />} onClick={openSearch} aria-label="搜索">
                <span>搜索</span><kbd className="header-search-key">⌘ K</kbd>
              </Button>
            </Tooltip>
            <Tooltip title={mode === 'dark' ? '切换到亮色' : '切换到暗色'}>
              <Button
                type="text"
                shape="circle"
                icon={mode === 'dark' ? <BulbFilled /> : <BulbOutlined />}
                onClick={toggle}
                aria-label="切换主题"
              />
            </Tooltip>
            <Button
              className="mobile-menu-btn"
              type="text"
              icon={<MenuOutlined />}
              onClick={() => setDrawerOpen(true)}
              aria-label="打开菜单"
              style={{ display: 'none' }}
            />
          </div>
        </div>
      </header>

      <Drawer
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontWeight: 800 }}>
            <span className="site-logo-mark">凌</span> {SITE.name}
          </span>
        }
        placement="right"
        width={260}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        closeIcon={<CloseOutlined />}
      >
        <nav aria-label="移动端导航" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {NAV.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => setDrawerOpen(false)}
              aria-current={isActive(item.href) ? 'page' : undefined}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                color: isActive(item.href) ? 'var(--brand)' : 'var(--text)',
                background: isActive(item.href) ? 'var(--brand-soft)' : 'transparent',
                fontWeight: 500,
              }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <Button block icon={<SearchOutlined />} style={{ marginTop: 16 }} onClick={() => { setDrawerOpen(false); openSearch(); }}>
          搜索文章
        </Button>
      </Drawer>

      <Modal
        title="搜索馆藏"
        aria-label="搜索馆藏"
        open={searchOpen}
        onCancel={() => setSearchOpen(false)}
        footer={null}
        closable={false}
        width={620}
        destroyOnClose
        afterOpenChange={(open) => {
          if (open) document.querySelector<HTMLInputElement>('.ant-modal .ant-input')?.focus();
        }}
        style={{ top: 90 }}
      >
        <Input
          autoFocus
          size="large"
          allowClear
          prefix={<SearchOutlined style={{ color: 'var(--text-tertiary)' }} />}
          placeholder="搜索标题、别名、标签、正文关键词…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleSearchKeys}
          role="combobox"
          aria-label="搜索馆藏"
          aria-autocomplete="list"
          aria-expanded={q.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={activeResult >= 0 ? `${listboxId}-${activeResult}` : undefined}
          variant="borderless"
          style={{ fontSize: 17, padding: '8px 0' }}
        />
        <div id={listboxId} role="listbox" aria-label="搜索结果" style={{ borderTop: '1px solid var(--border)', margin: '4px -24px 0', padding: '12px 24px 4px', maxHeight: 420, overflowY: 'auto' }}>
          {!q && (
            <div style={{ color: 'var(--text-tertiary)', fontSize: 13.5, padding: '12px 0' }}>
              输入关键词开始搜索。支持匹配标题、别名、摘要、分类、标签与正文。
            </div>
          )}
          {q && results.length === 0 && <div role="status"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有找到相关文章" /></div>}
          {results.map((r, resultIndex) => (
            <Link
              key={r.slug}
              id={`${listboxId}-${resultIndex}`}
              role="option"
              aria-selected={activeResult === resultIndex}
              tabIndex={-1}
              href={`/posts/${r.slug}/`}
              onClick={openResult}
              className={`search-result-item${activeResult === resultIndex ? ' active' : ''}`}
              style={{
                display: 'block',
                padding: '12px 10px',
                borderRadius: 8,
                color: 'var(--text)',
                background: activeResult === resultIndex ? 'var(--bg-soft)' : 'transparent',
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--bg-soft)'; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
            >
              <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>{r.title}</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6, display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {r.description}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Tag style={{ marginInlineEnd: 0 }}>{r.category}</Tag>
                {r.tags.slice(0, 3).map((t) => (
                  <Tag key={t} style={{ marginInlineEnd: 0 }}>{t}</Tag>
                ))}
                <span style={{ fontSize: 12, color: 'var(--text-tertiary)', marginLeft: 'auto' }}>{r.date}</span>
              </div>
            </Link>
          ))}
        </div>
        {q && results.length > 0 && <div className="search-result-hint"><kbd>↑</kbd><kbd>↓</kbd> 选择结果 <kbd>Enter</kbd> 打开</div>}
      </Modal>
    </>
  );
}
