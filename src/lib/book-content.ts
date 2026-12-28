import type { Book } from './books';
import { flattenChapters, findChapter } from './books';

export interface BookSection {
  kind: 'part' | 'appendix';
  title: string;
  subtitle?: string;
  entries: ReturnType<typeof flattenChapters>;
}

const sectionsCache = new WeakMap<Book, BookSection[]>();

/** 正文章连续编号，附录单独以 A、B……编号；书目定义在构建期保持不变。 */
export function getBookSections(book: Book): BookSection[] {
  const cached = sectionsCache.get(book);
  if (cached) return cached;

  // 每章只展开一次；不要为每个分部重新遍历整本书。
  const chapters = flattenChapters(book);
  const chaptersByPart = new Map<number, typeof chapters>();
  for (const chapter of chapters) {
    const entries = chaptersByPart.get(chapter.partIndex) ?? [];
    entries.push(chapter);
    chaptersByPart.set(chapter.partIndex, entries);
  }
  const sections: BookSection[] = book.parts.map((part, partIndex) => ({
    kind: 'part',
    title: part.title,
    subtitle: part.subtitle,
    entries: chaptersByPart.get(partIndex) ?? [],
  }));

  if (book.appendix?.length) {
    sections.push({
      kind: 'appendix',
      title: '附录',
      subtitle: '观测方法、工具与补充专题',
      entries: book.appendix.map((chapter, index) => ({
        book,
        part: { title: '附录', chapters: book.appendix ?? [] },
        partIndex: book.parts.length,
        chapterIndex: index,
        number: String.fromCharCode(65 + index),
        slug: chapter.slug,
        title: chapter.title ?? chapter.slug,
        partTitle: '附录',
      })),
    });
  }
  sectionsCache.set(book, sections);
  return sections;
}

export function getBookChapter(book: Book, slug: string) {
  return getBookSections(book)
    .flatMap((section) => section.entries)
    .find((chapter) => chapter.slug === slug) ?? null;
}

export function getAdjacentBookChapters(book: Book, slug: string) {
  const all = getBookSections(book).flatMap((section) => section.entries);
  const index = all.findIndex((chapter) => chapter.slug === slug);
  if (index === -1) return { prev: null, next: null, self: null };
  return {
    prev: index > 0 ? all[index - 1] : null,
    next: index + 1 < all.length ? all[index + 1] : null,
    self: all[index],
  };
}

/** 教材体例章节的小节、表、代码段和练习编号必须与书内章号一致。 */
export function chapterNumberErrors(book: Book, slug: string, body: string): string[] {
  const chapter = findChapter(book, slug);
  if (!chapter) return [];
  const match = body.match(/^##\s+(\d+)\.\d+/m);
  if (!match) return [];
  return Number(match[1]) === Number(chapter.number)
    ? []
    : [`《${book.title}》${slug} 是第 ${chapter.number} 章，正文却使用 ${match[1]}.x 编号`];
}
