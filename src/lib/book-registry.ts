import type { Book } from '@/lib/books';
import { allBooks } from '@/content/books';
import { getBookChapter, getBookSections } from './book-content';

export function getAllBooks(): Book[] {
  return allBooks;
}

export function getBookBySlug(slug: string): Book | null {
  return allBooks.find((b) => b.slug === slug) ?? null;
}

/** slug(文章) -> 所属书；同一章只能归属于一本书。 */
export function getBookOfPost(slug: string): Book | null {
  for (const book of allBooks) {
    if (getBookChapter(book, slug)) return book;
  }
  return null;
}

export interface BookLocation {
  book: Book;
  chapter: NonNullable<ReturnType<typeof getBookChapter>>;
}

/** 构建一次全局章节索引，避免每张卡片、每个规范链接都扫描全部书目。 */
const locationBySlug = new Map<string, BookLocation>(
  allBooks.flatMap((book) => getBookSections(book)
    .flatMap((section) => section.entries)
    .map((chapter) => [chapter.slug, { book, chapter }] as const)),
);

export function getBookLocation(slug: string): BookLocation | null {
  return locationBySlug.get(slug) ?? null;
}

/** 每篇文章只有一个规范阅读地址：书内章节优先，非书内文章仍使用 /posts/。 */
export function getCanonicalPostPath(slug: string): string {
  const location = getBookLocation(slug);
  return location ? `/books/${location.book.slug}/${slug}/` : `/posts/${slug}/`;
}
