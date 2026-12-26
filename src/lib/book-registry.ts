import type { Book } from '@/lib/books';
import { allBooks } from '@/content/books/dsa';

export function getAllBooks(): Book[] {
  return allBooks;
}

export function getBookBySlug(slug: string): Book | null {
  return allBooks.find((b) => b.slug === slug) ?? null;
}

/** slug(文章) -> 所属书 */
export function getBookOfPost(slug: string): Book | null {
  for (const b of allBooks) {
    for (const part of b.parts) {
      if (part.chapters.some((c) => c.slug === slug)) return b;
    }
  }
  return null;
}
