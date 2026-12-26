import type { MetadataRoute } from 'next';
import { getAllCategories, getAllPosts, getAllTags } from '@/lib/posts';
import { DIVISIONS, SUBLIBRARIES } from '@/lib/library';
import { PATHS } from '@/lib/paths';
import { getAllBooks } from '@/lib/book-registry';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_SITE_URL || 'https://example.com';
  const posts = getAllPosts();

  const postEntries = posts.map((p) => ({
    url: `${base}/posts/${p.slug}/`,
    lastModified: new Date(p.updated || p.date),
    changeFrequency: 'monthly' as const,
    priority: 0.8,
  }));

  const categoryEntries = getAllCategories().map((c) => ({
    url: `${base}/categories/${encodeURIComponent(c.name)}/`,
    changeFrequency: 'weekly' as const,
    priority: 0.5,
  }));

  const tagEntries = getAllTags().map((t) => ({
    url: `${base}/tags/${encodeURIComponent(t.name)}/`,
    changeFrequency: 'weekly' as const,
    priority: 0.4,
  }));

  const divisionEntries = DIVISIONS.map((d) => ({
    url: `${base}/library/${d.id}/`,
    changeFrequency: 'weekly' as const,
    priority: 0.7,
  }));

  const subLibraryEntries = Object.values(SUBLIBRARIES).map((s) => ({
    url: `${base}/library/${s.division}/${encodeURIComponent(s.category)}/`,
    changeFrequency: 'weekly' as const,
    priority: 0.6,
  }));

  const pathEntries = PATHS.map((p) => ({
    url: `${base}/paths/${p.slug}/`,
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  const bookEntries = getAllBooks().flatMap((b) => [
    { url: `${base}/books/${b.slug}/`, changeFrequency: 'monthly' as const, priority: 0.9 },
    ...b.parts.flatMap((part) =>
      part.chapters.map((ch) => ({
        url: `${base}/books/${b.slug}/${ch.slug}/`,
        changeFrequency: 'monthly' as const,
        priority: 0.8,
      }))
    ),
  ]);

  return [
    { url: `${base}/`, changeFrequency: 'daily', priority: 1 },
    { url: `${base}/books/`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/library/`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/catalog/`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/paths/`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/archive/`, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${base}/tags/`, changeFrequency: 'weekly', priority: 0.5 },
    { url: `${base}/about/`, changeFrequency: 'monthly', priority: 0.5 },
    ...postEntries,
    ...bookEntries,
    ...divisionEntries,
    ...subLibraryEntries,
    ...pathEntries,
    ...categoryEntries,
    ...tagEntries,
  ];
}
