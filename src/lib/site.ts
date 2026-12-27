export const SITE = {
  name: '凌',
  title: '凌 · 图书馆',
  description:
    '一座可以随时查阅的个人图书馆：计算机科学与中国文学两个分馆，按学科、分馆、条目组织，配有总索引与阅读路径。',
  author: '凌',
  keywords: ['图书馆', '计算机科学', '中国文学', '读书笔记', '知识库', '算法', '操作系统', '网络'],
};

/** 不依赖部署环境变量也能生成正确的公开 URL；环境变量只用于有意的域名切换。 */
export function getSiteUrl() {
  const value = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://ling-blog-2zh.pages.dev';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname === 'example.com' || url.username || url.password || url.search || url.hash) {
    throw new Error('NEXT_PUBLIC_SITE_URL 必须是有效的公开 HTTPS 域名，不能包含凭据、查询参数或片段。');
  }
  return url.origin;
}

export const SITE_URL = getSiteUrl();
export const SOCIAL_IMAGE = {
  url: '/social-card.png',
  width: 1200,
  height: 630,
  alt: '凌 · 图书馆——两个世界，一座图书馆',
};

export interface NavItem {
  key: string;
  label: string;
  href: string;
}

export const NAV: NavItem[] = [
  { key: '/', label: '首页', href: '/' },
  { key: '/books/', label: '书目', href: '/books/' },
  { key: '/library/', label: '分馆', href: '/library/' },
  { key: '/catalog/', label: '总索引', href: '/catalog/' },
  { key: '/paths/', label: '阅读路径', href: '/paths/' },
  { key: '/archive/', label: '归档', href: '/archive/' },
  { key: '/about/', label: '关于', href: '/about/' },
];
