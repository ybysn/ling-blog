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
  return allBooks.find((book) => getBookChapter(book, slug)) ?? null;
}
