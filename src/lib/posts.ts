import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeSlug from 'rehype-slug';
import rehypeAutolinkHeadings from 'rehype-autolink-headings';
import rehypeHighlight from 'rehype-highlight';
import rehypeStringify from 'rehype-stringify';
import GithubSlugger from 'github-slugger';

export interface TocItem {
  id: string;
  text: string;
  depth: number;
}

export interface PostMeta {
  slug: string;
  title: string;
  date: string;
  updated?: string;
  description: string;
  category: string;
  tags: string[];
  /** 别名：检索与索引时一并匹配 */
  aliases: string[];
  /** 参见：显式指定的相关条目 slug */
  seeAlso: string[];
  featured: boolean;
  draft: boolean;
  readingTime: number;
  wordCount: number;
}

export interface Post extends PostMeta {
  html: string;
  toc: TocItem[];
}

const POSTS_DIR = path.join(process.cwd(), 'content', 'posts');
const INDEX_DIR = path.join(process.cwd(), '.content-index');
const INDEX_META_FILE = path.join(INDEX_DIR, 'posts.json');
const INDEX_CONTENT_FILE = path.join(INDEX_DIR, 'content.json');

/* ---------------------------------- 工具 ---------------------------------- */

function countWords(text: string): { words: number; minutes: number } {
  const cn = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const en = (text.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
  const minutes = Math.max(1, Math.round(cn / 400 + en / 200));
  return { words: cn + en, minutes };
}

function normalizeTags(tags: unknown): string[] {
  if (Array.isArray(tags)) return tags.map((t) => String(t).trim()).filter(Boolean);
  if (typeof tags === 'string') return tags.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
  return [];
}

function toIsoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const str = String(value ?? '').trim();
  return str.slice(0, 10);
}

/* ------------------------------- Markdown 管线 ------------------------------ */

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype)
  .use(rehypeKatex)
  .use(rehypeSlug)
  .use(rehypeAutolinkHeadings, {
    behavior: 'append',
    properties: { className: ['heading-anchor'], ariaHidden: 'true', tabIndex: -1 },
    content: {
      type: 'element',
      tagName: 'span',
      properties: { className: ['anchor-mark'] },
      children: [{ type: 'text', value: '#' }],
    },
  })
  .use(rehypeHighlight, { detect: false, ignoreMissing: true })
  .use(rehypeStringify);

function extractToc(markdown: string): TocItem[] {
  const slugger = new GithubSlugger();
  const tree = unified().use(remarkParse).parse(markdown) as any;
  const toc: TocItem[] = [];

  const textOf = (node: any): string => {
    if (!node) return '';
    if (node.type === 'text' || node.type === 'inlineCode') return node.value ?? '';
    if (Array.isArray(node.children)) return node.children.map(textOf).join('');
    return '';
  };

  for (const node of tree.children ?? []) {
    if (node.type === 'heading' && node.depth >= 2 && node.depth <= 3) {
      const text = textOf(node).trim();
      if (!text) continue;
      toc.push({ id: slugger.slug(text), text, depth: node.depth });
    }
  }
  return toc;
}

export async function renderMarkdown(markdown: string): Promise<string> {
  const file = await processor.process(markdown);
  return String(file);
}

/* --------------------------------- 读取文章 -------------------------------- */

interface RawPost {
  meta: PostMeta;
  content: string;
}

interface ContentIndex {
  posts: RawPost[];
  bySlug: Map<string, RawPost>;
  rendered: Map<string, Post>;
}

let contentIndexCache: ContentIndex | null = null;

function readBuildIndex(): RawPost[] | null {
  try {
    if (!fs.existsSync(INDEX_META_FILE) || !fs.existsSync(INDEX_CONTENT_FILE)) return null;
    const metas = JSON.parse(fs.readFileSync(INDEX_META_FILE, 'utf8')) as (PostMeta & {
      pinyin?: string;
      initials?: string;
      canonicalPath?: string;
    })[];
    const contents = JSON.parse(fs.readFileSync(INDEX_CONTENT_FILE, 'utf8')) as Record<string, string>;
    if (!Array.isArray(metas)) return null;
    return metas
      .map((entry) => {
        const { pinyin: _pinyin, initials: _initials, canonicalPath: _canonicalPath, ...meta } = entry;
        const content = contents[meta.slug];
        if (typeof content !== 'string' || meta.draft) return null;
        return { meta, content };
      })
      .filter((item): item is RawPost => Boolean(item));
  } catch {
    return null;
  }
}

function buildContentIndex(): ContentIndex {
  const indexed = readBuildIndex();
  if (indexed) {
    return { posts: indexed, bySlug: new Map(indexed.map((p) => [p.meta.slug, p])), rendered: new Map() };
  }
  if (!fs.existsSync(POSTS_DIR)) return { posts: [], bySlug: new Map(), rendered: new Map() };
  const files = fs
    .readdirSync(POSTS_DIR)
    .filter((f) => f.endsWith('.md') && !f.startsWith('_'));

  const posts = files
    .map((file) => {
      const slug = file.replace(/\.md$/, '');
      const raw = fs.readFileSync(path.join(POSTS_DIR, file), 'utf8');
      const { data, content } = matter(raw);
      const { words, minutes } = countWords(content);
      const meta: PostMeta = {
        slug,
        title: String(data.title ?? slug),
        date: toIsoDate(data.date),
        updated: data.updated ? toIsoDate(data.updated) : undefined,
        description: String(data.description ?? ''),
        category: String(data.category ?? '未分类'),
        tags: normalizeTags(data.tags),
        aliases: normalizeTags(data.aliases),
        seeAlso: normalizeTags(data.seeAlso),
        featured: Boolean(data.featured),
        draft: Boolean(data.draft),
        readingTime: minutes,
        wordCount: words,
      };
      return { meta, content };
    })
    .filter((p) => !p.meta.draft)
    .sort((a, b) => (a.meta.date < b.meta.date ? 1 : -1));

  return { posts, bySlug: new Map(posts.map((p) => [p.meta.slug, p])), rendered: new Map() };
}

/** 构建进程内只扫描、解析一次 Markdown；页面与构建脚本共享同一份元数据。 */
function getContentIndex(): ContentIndex {
  if (!contentIndexCache) contentIndexCache = buildContentIndex();
  return contentIndexCache;
}

export function getAllPosts(): PostMeta[] {
  return getContentIndex().posts.map((p) => p.meta);
}

export function getRawPostContent(slug: string): string | null {
  return getContentIndex().bySlug.get(slug)?.content ?? null;
}

export function getPostBySlug(slug: string): Post | null {
  const index = getContentIndex();
  const cached = index.rendered.get(slug);
  if (cached) return cached;
  const found = index.bySlug.get(slug);
  if (!found) return null;
  const html = processor.processSync(found.content);
  const rendered: Post = { ...found.meta, html: String(html), toc: extractToc(found.content) };
  index.rendered.set(slug, rendered);
  return rendered;
}

export function getAdjacentPosts(slug: string): { prev: PostMeta | null; next: PostMeta | null } {
  const posts = getAllPosts();
  const index = posts.findIndex((p) => p.slug === slug);
  if (index === -1) return { prev: null, next: null };
  return {
    prev: index + 1 < posts.length ? posts[index + 1] : null, // 更早的一篇
    next: index - 1 >= 0 ? posts[index - 1] : null, // 更新的一篇
  };
}

export interface TaxItem {
  name: string;
  count: number;
  posts: PostMeta[];
}

export function getAllCategories(): TaxItem[] {
  const map = new Map<string, PostMeta[]>();
  for (const post of getAllPosts()) {
    const list = map.get(post.category) ?? [];
    list.push(post);
    map.set(post.category, list);
  }
  return [...map.entries()]
    .map(([name, posts]) => ({ name, count: posts.length, posts }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

export function getAllTags(): TaxItem[] {
  const map = new Map<string, PostMeta[]>();
  for (const post of getAllPosts()) {
    for (const tag of post.tags) {
      const list = map.get(tag) ?? [];
      list.push(post);
      map.set(tag, list);
    }
  }
  return [...map.entries()]
    .map(([name, posts]) => ({ name, count: posts.length, posts }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

export function getPostsByCategory(name: string): PostMeta[] {
  return getAllPosts().filter((p) => p.category === name);
}

export function getPostsByTag(name: string): PostMeta[] {
  return getAllPosts().filter((p) => p.tags.includes(name));
}

export function getStats(): { posts: number; categories: number; tags: number; updated: string } {
  const posts = getAllPosts();
  return {
    posts: posts.length,
    categories: new Set(posts.map((p) => p.category)).size,
    tags: new Set(posts.flatMap((p) => p.tags)).size,
    updated: posts[0]?.date ?? '',
  };
}

export function formatDate(date: string): string {
  return date;
}

export function groupByYear(posts: PostMeta[]): { year: string; posts: PostMeta[] }[] {
  const map = new Map<string, PostMeta[]>();
  for (const post of posts) {
    const year = post.date.slice(0, 4) || '未知';
    const list = map.get(year) ?? [];
    list.push(post);
    map.set(year, list);
  }
  return [...map.entries()].map(([year, list]) => ({ year, posts: list }));
}
