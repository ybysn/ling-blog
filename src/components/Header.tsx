'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button, Drawer, Input, Modal, Tag, Tooltip } from 'antd';
import type { InputRef } from 'antd';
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
  pinyin?: string;
  initials?: string;
}

export default function Header() {
  const pathname = usePathname();
  const { mode, toggle } = useThemeMode();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState<SearchHit[] | null>(null);
  const [searchError, setSearchError] = useState(false);
  const searchInputRef = useRef<InputRef>(null);
  const [activeResult, setActiveResult] = useState(-1);
  const searchId = useId().replace(/:/g, '');
  const inputId = `search-input-${searchId}`;
  const listboxId = `search-results-${searchId}`;
  const statusId = `search-status-${searchId}`;

  const isActive = (href: string) => {
    const clean = pathname?.replace(/\/$/, '') || '/';
    const target = href.replace(/\/$/, '') || '/';
    if (target === '/') return clean === '' || clean === '/';
    return clean === target || clean.startsWith(target + '/');
  };

  const openSearch = useCallback(async () => {
    setSearchOpen(true);
    if (!index && !searchError) {
      try {
        const res = await fetch('/search-index.json');
        if (!res.ok) throw new Error(`Search index returned ${res.status}`);
        setIndex(await res.json());
      } catch {
        setSearchError(true);
      }
    }
  }, [index, searchError]);

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchError(false);
    setActiveResult(-1);
  };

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
  const results = !q || !index ? [] : index
    .map((item) => {
      const haystack = `${item.title} ${item.description} ${item.tags.join(' ')} ${(item.aliases ?? []).join(' ')} ${item.category} ${item.body} ${item.pinyin ?? ''} ${item.initials ?? ''}`.toLowerCase().replace(/\s+/g, ' ');
      if (!haystack.includes(q) && !haystack.replace(/\s/g, '').includes(q.replace(/\s/g, ''))) return { item, score: 0 };
      let score = 0;
      if (item.title.toLowerCase().includes(q)) score += 10;
      if (item.description.toLowerCase().includes(q)) score += 5;
      if (item.tags.some((t) => t.toLowerCase().includes(q))) score += 6;
      if (item.category.toLowerCase().includes(q)) score += 3;
      if (item.body.toLowerCase().includes(q)) score += 1;
      const compactQuery = q.replace(/\s/g, '');
      if (item.pinyin?.replace(/\s/g, '').includes(compactQuery)) score += 4;
      if (item.initials?.replace(/\s/g, '').includes(compactQuery)) score += 3;
      return { item, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((r) => r.item);

  useEffect(() => {
    if (activeResult >= results.length) setActiveResult(-1);
  }, [activeResult, results.length]);

  const handleSearchKeys = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = activeResult < 0
        ? (event.key === 'ArrowDown' ? 0 : results.length - 1)
        : (activeResult + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      setActiveResult(next);
      window.requestAnimationFrame(() => {
        document.getElementById(`${listboxId}-${next}`)?.scrollIntoView({ block: 'nearest' });
      });
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : results.length - 1;
      setActiveResult(next);
      window.requestAnimationFrame(() => {
        document.getElementById(`${listboxId}-${next}`)?.scrollIntoView({ block: 'nearest' });
      });
    } else if (event.key === 'Escape' && activeResult >= 0) {
      event.preventDefault();
      event.stopPropagation();
      setActiveResult(-1);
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
              <Link key={item.key} href={item.href} className={isActive(item.href) ? 'active' : ''} aria-current={isActive(item.href) ? 'page' : undefined}>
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
        onCancel={closeSearch}
        footer={null}
        closable={{ 'aria-label': '关闭搜索' }}
        closeIcon={<CloseOutlined />}
        width={620}
        destroyOnClose
        afterOpenChange={(open) => {
          if (open) searchInputRef.current?.focus();
        }}
        style={{ top: 90 }}
      >
        <Input
          ref={searchInputRef}
          id={inputId}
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
          aria-expanded={Boolean(q && index && results.length > 0)}
          aria-controls={q && index && results.length > 0 ? listboxId : undefined}
          aria-activedescendant={activeResult >= 0 ? `${listboxId}-${activeResult}` : undefined}
          aria-describedby={statusId}
          variant="borderless"
          style={{ fontSize: 17, padding: '8px 0' }}
        />
        <div id={statusId} className="search-status" role="status" aria-live="polite" aria-atomic="true">
          {searchError && '搜索索引暂时不可用，请关闭搜索后重试。'}
          {!searchError && !index && '正在准备馆藏索引…'}
          {!searchError && index && !q && '输入关键词，搜索标题、别名、摘要、分类、标签与正文。'}
          {!searchError && index && q && results.length === 0 && '没有找到相关文章，请尝试其他关键词。'}
          {!searchError && index && q && results.length > 0 && `找到 ${results.length} 条优先结果，可用上下方向键选择。`}
        </div>
        {q && index && results.length > 0 && (
          <div id={listboxId} role="listbox" aria-label="搜索结果" className="search-results">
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
                onMouseEnter={() => setActiveResult(resultIndex)}
              >
                <div className="search-result-title">{r.title}</div>
                <div className="search-result-description">{r.description}</div>
                <div className="search-result-meta">
                  <Tag style={{ marginInlineEnd: 0 }}>{r.category}</Tag>
                  {r.tags.slice(0, 3).map((t) => (
                    <Tag key={t} style={{ marginInlineEnd: 0 }}>{t}</Tag>
                  ))}
                  <span className="search-result-date">{r.date}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
        {q && results.length > 0 && <div className="search-result-hint" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> 选择结果 <kbd>Enter</kbd> 打开 <kbd>Esc</kbd> 关闭</div>}
      </Modal>
    </>
  );
}
