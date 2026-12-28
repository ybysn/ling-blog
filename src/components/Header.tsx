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
  pagefindScore?: number;
  title: string;
  description: string;
  category: string;
  tags: string[];
  aliases?: string[];
  date: string;
  canonicalPath: string;
  pinyin?: string;
  initials?: string;
}

interface PagefindDocument {
  url: string;
  excerpt?: string;
  meta?: Record<string, string>;
}

interface PagefindResult {
  data: () => Promise<PagefindDocument>;
}

interface PagefindModule {
  options: (opts: { baseUrl: string }) => Promise<void>;
  search: (query: string) => Promise<{ results: PagefindResult[] }>;
}

function splitMeta(value: string | undefined): string[] {
  return value ? value.split('|').map((item) => item.trim()).filter(Boolean) : [];
}

function stripExcerpt(value: string | undefined): string {
  return (value ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function metaScore(item: SearchHit, q: string): number {
  const compactQuery = q.replace(/\s/g, '');
  const title = item.title.toLowerCase();
  const description = item.description.toLowerCase();
  const category = item.category.toLowerCase();
  const tags = item.tags.join(' ').toLowerCase();
  const aliases = (item.aliases ?? []).join(' ').toLowerCase();
  const haystack = `${title} ${description} ${tags} ${aliases} ${category} ${item.pinyin ?? ''} ${item.initials ?? ''}`;
  if (!haystack.includes(q) && !haystack.replace(/\s/g, '').includes(compactQuery)) return 0;
  let score = 0;
  if (title.includes(q)) score += 10;
  if (description.includes(q)) score += 5;
  if (item.tags.some((tag) => tag.toLowerCase().includes(q))) score += 6;
  if (item.aliases?.some((alias) => alias.toLowerCase().includes(q))) score += 6;
  if (category.includes(q)) score += 3;
  if (item.pinyin?.replace(/\s/g, '').includes(compactQuery)) score += 4;
  if (item.initials?.replace(/\s/g, '').includes(compactQuery)) score += 3;
  return score;
}

export default function Header() {
  const pathname = usePathname();
  const { mode, toggle } = useThemeMode();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState<SearchHit[] | null>(null);
  const [searchError, setSearchError] = useState(false);
  const [pagefindResults, setPagefindResults] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [fullTextReady, setFullTextReady] = useState(false);
  const [fullTextError, setFullTextError] = useState(false);
  const searchInputRef = useRef<InputRef>(null);
  const pagefindRef = useRef<PagefindModule | null>(null);
  const pagefindRequestRef = useRef<Promise<PagefindModule> | null>(null);
  const searchSequence = useRef(0);
  const fullTextSequence = useRef(0);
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

  const loadFullText = useCallback(async () => {
    if (pagefindRef.current) {
      setFullTextReady(true);
      return pagefindRef.current;
    }
    if (!pagefindRequestRef.current) {
      pagefindRef.current = null;
      setFullTextReady(false);
      const sequence = ++fullTextSequence.current;
      pagefindRequestRef.current = (async () => {
        // Pagefind 的运行时 bundle 位于静态导出目录 out/pagefind，不能交给 Next 打包。
        const dynamicImport = new Function('path', 'return import(path)') as (path: string) => Promise<PagefindModule>;
        const pagefind = await dynamicImport('/pagefind/pagefind.js');
        await pagefind.options({ baseUrl: '/' });
        // Wasm 初始化与首次检索都在这里完成，避免只加载了脚本就误报全文检索就绪。
        await pagefind.search('');
        return pagefind;
      })().then((pagefind) => {
        if (sequence !== fullTextSequence.current) throw new Error('Search dialog closed');
        pagefindRef.current = pagefind;
        setFullTextReady(true);
        setFullTextError(false);
        return pagefind;
      }).catch((error) => {
        if (sequence === fullTextSequence.current) {
          pagefindRequestRef.current = null;
          setFullTextError(true);
        }
        throw error;
      });
    }
    return pagefindRequestRef.current;
  }, []);

  const loadSearchIndex = useCallback(async () => {
    setSearchError(false);
    setFullTextError(false);
    fullTextSequence.current += 1;
    pagefindRequestRef.current = null;
    void loadFullText().catch(() => undefined);
    try {
      const metaResponse = await fetch('/search-index.json');
      if (!metaResponse.ok) throw new Error(`Search metadata returned ${metaResponse.status}`);
      const meta = await metaResponse.json() as SearchHit[];
      if (!Array.isArray(meta)) throw new Error('Invalid search metadata');
      setIndex(meta);
    } catch {
      setIndex(null);
      setSearchError(true);
    }
  }, [loadFullText]);

  const openSearch = useCallback(async () => {
    setSearchOpen(true);
    if (!index && !searchError) await loadSearchIndex();
    else if (!fullTextReady) void loadFullText().catch(() => undefined);
  }, [index, loadSearchIndex, searchError, fullTextReady, loadFullText]);

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchError(false);
    setFullTextError(false);
    setActiveResult(-1);
    setPagefindResults([]);
    setSearching(false);
    searchSequence.current += 1;
    fullTextSequence.current += 1;
    pagefindRequestRef.current = null;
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

  useEffect(() => {
    if (!searchOpen || !q || !index || !fullTextReady || !pagefindRef.current) {
      setPagefindResults([]);
      setSearching(false);
      return;
    }
    const sequence = ++searchSequence.current;
    setPagefindResults([]);
    setSearching(true);
    // 元数据命中会立即显示；连续输入结束后再请求全文，避免加载无用分块。
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const pagefind = pagefindRef.current;
          if (!pagefind) return;
          const response = await pagefind.search(query.trim());
          const documents = await Promise.all(response.results.slice(0, 8).map((result) => result.data()));
          if (sequence !== searchSequence.current) return;
          setPagefindResults(documents.map((doc, position) => {
            const meta = doc.meta ?? {};
            const url = doc.url || '';
            return {
              slug: meta.slug || url.replace(/^\/|\/$/g, '').split('/').pop() || url,
              title: meta.title || stripExcerpt(doc.excerpt) || url,
              description: meta.description || stripExcerpt(doc.excerpt),
              category: meta.category || '未分类',
              tags: splitMeta(meta.tags),
              aliases: splitMeta(meta.aliases),
              date: meta.date || '',
              canonicalPath: meta.canonicalPath || url,
              pinyin: meta.pinyin,
              initials: meta.initials,
              pagefindScore: 8 - position,
            };
          }));
        } catch {
          if (sequence === searchSequence.current) {
            setPagefindResults([]);
            setFullTextError(true);
          }
        } finally {
          if (sequence === searchSequence.current) setSearching(false);
        }
      })();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [q, query, searchOpen, index, fullTextReady]);

  const results = !q || !index ? [] : (() => {
    const byPath = new Map<string, { item: SearchHit; score: number; order: number }>();
    pagefindResults.forEach((item, position) => {
      const pagefindScore = item.pagefindScore ?? 1;
      byPath.set(item.canonicalPath, { item, score: 10 + pagefindScore, order: position });
    });
    index.forEach((item, position) => {
      const score = metaScore(item, q);
      if (!score) return;
      const existing = byPath.get(item.canonicalPath);
      if (existing) {
        existing.score += score;
        existing.item = { ...existing.item, ...item, description: existing.item.description || item.description };
      } else {
        byPath.set(item.canonicalPath, { item, score, order: pagefindResults.length + position });
      }
    });
    return [...byPath.values()]
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, 8)
      .map((entry) => entry.item);
  })();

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
    setPagefindResults([]);
  };

  const retryFullText = () => {
    pagefindRef.current = null;
    pagefindRequestRef.current = null;
    setFullTextReady(false);
    setFullTextError(false);
    void loadFullText().catch(() => undefined);
  };

  const ready = Boolean(index);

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
          aria-expanded={Boolean(q && ready && results.length > 0)}
          aria-controls={q && ready && results.length > 0 ? listboxId : undefined}
          aria-activedescendant={activeResult >= 0 ? `${listboxId}-${activeResult}` : undefined}
          aria-describedby={statusId}
          variant="borderless"
          style={{ fontSize: 17, padding: '8px 0' }}
        />
        <div id={statusId} className="search-status" role="status" aria-live="polite" aria-atomic="true">
          {searchError && '搜索索引暂时不可用，请关闭搜索后重试。'}
          {!searchError && !ready && '正在准备馆藏索引…'}
          {!searchError && ready && fullTextError && '全文检索暂不可用，仍可搜索标题、别名、标签与拼音。'}
          {!searchError && ready && !fullTextError && !q && '输入关键词，搜索标题、别名、摘要、分类、标签与正文。'}
          {!searchError && ready && !fullTextError && q && !fullTextReady && '正在准备全文检索，标题、别名、标签与拼音结果已可使用。'}
          {!searchError && ready && !fullTextError && q && fullTextReady && searching && '正在检索全文…'}
          {!searchError && ready && !fullTextError && q && fullTextReady && !searching && results.length === 0 && '没有找到相关文章，请尝试其他关键词。'}
          {!searchError && ready && !fullTextError && q && fullTextReady && !searching && results.length > 0 && `找到 ${results.length} 条优先结果，可用上下方向键选择。`}
        </div>
        {ready && fullTextError && (
          <Button type="link" className="search-retry" onClick={retryFullText}>重试全文检索</Button>
        )}
        {q && ready && results.length > 0 && (
          <div id={listboxId} role="listbox" aria-label="搜索结果" className="search-results">
            {results.map((r, resultIndex) => (
              <Link
                key={r.canonicalPath}
                id={`${listboxId}-${resultIndex}`}
                role="option"
                aria-selected={activeResult === resultIndex}
                tabIndex={-1}
                href={r.canonicalPath}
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
