import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const output = path.join(root, '.next', 'book-validation');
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
const content = await import(pathToFileURL(path.join(output, 'book-content.mjs')).href);
const books = (await import(pathToFileURL(path.join(output, 'index.mjs')).href)).allBooks;
const errors = [];
const owners = new Map();
const postSlugs = new Set(fs.readdirSync(path.join(root, 'content', 'posts')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)));

for (const book of books) {
  for (const section of content.getBookSections(book)) {
    if (section.title === '附录' && section.kind !== 'appendix') errors.push(`《${book.title}》的分部不得使用保留名称「附录」`);
    for (const chapter of section.entries) {
      if (!postSlugs.has(chapter.slug)) errors.push(`《${book.title}》引用了不存在的章节 ${chapter.slug}`);
      if (owners.has(chapter.slug)) errors.push(`${chapter.slug} 同时属于《${owners.get(chapter.slug)}》与《${book.title}》`);
      owners.set(chapter.slug, book.title);
      const body = fs.readFileSync(path.join(root, 'content', 'posts', `${chapter.slug}.md`), 'utf8');
      errors.push(...content.chapterNumberErrors(book, chapter.slug, body));
    }
  }
}
if (new Set(books.map((book) => book.slug)).size !== books.length) errors.push('存在重复书籍 slug');
const unownedPosts = [...postSlugs].filter((slug) => !owners.has(slug));
if (unownedPosts.length) errors.push(`存在 ${unownedPosts.length} 个未归属书目的正文：${unownedPosts.slice(0, 8).join(', ')}${unownedPosts.length > 8 ? '…' : ''}`);
if (errors.length) {
  console.error('[books] 校验失败：\n' + errors.map((error) => `  - ${error}`).join('\n'));
  process.exit(1);
}
console.log(`[books] ${books.length} 本书、${owners.size} 个正文章及附录：引用、归属与教材编号校验通过`);
for (const book of books) {
  console.log(`  ${book.title}: ${book.parts.length} 部 ${book.parts.reduce((n, part) => n + part.chapters.length, 0)} 章，附录 ${book.appendix?.length ?? 0} 节`);
}
