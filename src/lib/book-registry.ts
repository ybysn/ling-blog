import type { Book } from '@/lib/books';
import { allBooks } from '@/content/books';
import { getBookChapter } from './book-content';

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

/** 文章在书目中的唯一位置，供 canonical、搜索结果与阅读入口统一使用。 */
export function getBookLocation(slug: string): BookLocation | null {
  for (const book of allBooks) {
    const chapter = getBookChapter(book, slug);
    if (chapter) return { book, chapter };
  }
  return null;
}

/** 每篇文章只有一个规范阅读地址：书内章节优先，非书内文章仍使用 /posts/。 */
export function getCanonicalPostPath(slug: string): string {
  const location = getBookLocation(slug);
  return location ? `/books/${location.book.slug}/${slug}/` : `/posts/${slug}/`;
}
