import type { Book } from './books';
import { flattenChapters, findChapter } from './books';

export interface BookSection {
  kind: 'part' | 'appendix';
  title: string;
  subtitle?: string;
  entries: ReturnType<typeof flattenChapters>;
}

/** 正文章连续编号，附录单独以 A、B……编号。 */
export function getBookSections(book: Book): BookSection[] {
  const sections: BookSection[] = book.parts.map((part) => ({
    kind: 'part',
    title: part.title,
    subtitle: part.subtitle,
    entries: flattenChapters(book).filter((chapter) => chapter.part.title === part.title),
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
