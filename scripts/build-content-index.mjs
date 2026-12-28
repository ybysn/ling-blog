import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { pathToFileURL } from 'node:url';
import matter from 'gray-matter';
import { pinyin } from 'pinyin-pro';

const root = process.cwd();
const postsDir = path.join(root, 'content', 'posts');
const outDir = path.join(root, '.content-index');
const metaFile = path.join(outDir, 'posts.json');
const contentFile = path.join(outDir, 'content.json');

const normalizeList = (value) => {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
  return [];
};

const toIsoDate = (value) => {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? '').trim().slice(0, 10);
};

const countWords = (text) => {
  const cn = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const en = (text.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
  return { words: cn + en, minutes: Math.max(1, Math.round(cn / 400 + en / 200)) };
};

/** 构建时生成拼音与首字母，客户端无需遍历正文反复转换。 */
export function searchPinyin(...values) {
  const text = values.filter(Boolean).join(' ');
  return {
    pinyin: pinyin(text, { toneType: 'none', type: 'array' }).join('').toLowerCase(),
    initials: pinyin(text, { toneType: 'none', pattern: 'first', type: 'array' }).join('').toLowerCase(),
  };
}

/** 编译书目录，生成唯一规范阅读地址，保证搜索 fallback 与 Pagefind 指向同一章节。 */
async function buildCanonicalMap() {
  const output = path.join(root, '.next', 'content-index-books');
  fs.mkdirSync(output, { recursive: true });
  const files = [
    ...fs.readdirSync(path.join(root, 'src', 'content', 'books'))
      .filter((name) => name.endsWith('.ts'))
      .map((name) => path.join(root, 'src', 'content', 'books', name)),
    path.join(root, 'src', 'lib', 'book-content.ts'),
  ];
  for (const file of files) {
    const name = path.basename(file);
    const source = fs.readFileSync(file, 'utf8');
    const compiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
    }).outputText
      .replace("from '@/lib/books'", 'from "./books.mjs"')
      .replace(/(from '\.\/[a-z0-9-]+)'/g, "$1.mjs'");
    fs.writeFileSync(path.join(output, name.replace(/\.ts$/, '.mjs')), compiled);
  }
  fs.writeFileSync(path.join(output, 'books.mjs'), `
export const flattenChapters = (book) => {
  const out = []; let n = 0;
  book.parts.forEach((part, partIndex) => part.chapters.forEach((chapter, chapterIndex) => {
    n += 1;
    out.push({ ...chapter, book, part, partIndex, chapterIndex, number: String(n), title: chapter.title ?? chapter.slug, partTitle: part.title });
  }));
  return out;
};
export const findChapter = (book, slug) => flattenChapters(book).find((c) => c.slug === slug) ?? null;
`);
  const content = await import(pathToFileURL(path.join(output, 'book-content.mjs')).href + `?t=${Date.now()}`);
  const books = (await import(pathToFileURL(path.join(output, 'index.mjs')).href + `?t=${Date.now()}`)).allBooks;
  const map = new Map();
  for (const book of books) {
    for (const section of content.getBookSections(book)) {
      for (const entry of section.entries) {
        map.set(entry.slug, `/books/${book.slug}/${entry.slug}/`);
      }
    }
  }
  return map;
}

const canonicalMap = await buildCanonicalMap();
const files = fs.existsSync(postsDir)
  ? fs.readdirSync(postsDir).filter((file) => file.endsWith('.md') && !file.startsWith('_'))
  : [];

const posts = [];
const contentBySlug = {};

for (const file of files) {
  const raw = fs.readFileSync(path.join(postsDir, file), 'utf8');
  const { data, content } = matter(raw);
  if (data.draft) continue;
  const slug = file.replace(/\.md$/, '');
  const title = String(data.title ?? slug);
  const category = String(data.category ?? '未分类');
  const tags = normalizeList(data.tags);
  const aliases = normalizeList(data.aliases);
  const seeAlso = normalizeList(data.seeAlso);
  const { words, minutes } = countWords(content);
  const date = toIsoDate(data.date);
  posts.push({
    slug,
    title,
    date,
    updated: data.updated ? toIsoDate(data.updated) : undefined,
    description: String(data.description ?? ''),
    category,
    tags,
    aliases,
    seeAlso,
    featured: Boolean(data.featured),
    draft: false,
    readingTime: minutes,
    wordCount: words,
    canonicalPath: canonicalMap.get(slug) ?? `/posts/${slug}/`,
    ...searchPinyin(title, category, ...tags, ...aliases),
  });
  contentBySlug[slug] = content;
}

posts.sort((a, b) => (a.date < b.date ? 1 : -1));
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(metaFile, JSON.stringify(posts), 'utf8');
fs.writeFileSync(contentFile, JSON.stringify(contentBySlug), 'utf8');
console.log(`[content-index] ${posts.length} posts -> .content-index/posts.json + content.json`);
