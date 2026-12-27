import type { MetadataRoute } from 'next';
import { getAllCategories, getAllPosts, getAllTags } from '@/lib/posts';
import { DIVISIONS, SUBLIBRARIES } from '@/lib/library';
import { PATHS } from '@/lib/paths';
import { getAllBooks, getCanonicalPostPath } from '@/lib/book-registry';
import { SITE_URL } from '@/lib/site';
import { taxonomySlug } from '@/lib/taxonomy';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = SITE_URL;
  const posts = getAllPosts();
  const postBySlug = new Map(posts.map((post) => [post.slug, post]));
  const modified = (post: (typeof posts)[number]) => new Date(post.updated || post.date);
  const latestModified = (...slugs: string[]) => {
    const dates = slugs.flatMap((slug) => {
      const post = postBySlug.get(slug);
      return post ? [modified(post)] : [];
    });
    return dates.length ? new Date(Math.max(...dates.map(Number))) : undefined;
  };
  const collectionModified = (filter: (post: (typeof posts)[number]) => boolean) => latestModified(...posts.filter(filter).map((post) => post.slug));

  const postEntries = posts.filter((p) => getCanonicalPostPath(p.slug) === `/posts/${p.slug}/`).map((p) => ({
    url: `${base}/posts/${p.slug}/`,
    lastModified: modified(p),
    changeFrequency: 'monthly' as const,
    priority: 0.8,
  }));

  const categoryEntries = getAllCategories().map((c) => ({
    url: `${base}/categories/${taxonomySlug(c.name)}/`,
    lastModified: collectionModified((post) => post.category === c.name),
    changeFrequency: 'weekly' as const,
    priority: 0.5,
  }));

  const tagEntries = getAllTags().map((t) => ({
    url: `${base}/tags/${taxonomySlug(t.name)}/`,
    lastModified: collectionModified((post) => post.tags.includes(t.name)),
    changeFrequency: 'weekly' as const,
    priority: 0.4,
  }));

  const divisionEntries = DIVISIONS.map((d) => ({
    url: `${base}/library/${d.id}/`,
    lastModified: collectionModified((post) => Object.values(SUBLIBRARIES).some((s) => s.division === d.id && s.category === post.category)),
    changeFrequency: 'weekly' as const,
    priority: 0.7,
  }));

  const subLibraryEntries = Object.values(SUBLIBRARIES).map((s) => ({
    url: `${base}/library/${s.division}/${encodeURIComponent(s.category)}/`,
    lastModified: collectionModified((post) => post.category === s.category),
    changeFrequency: 'weekly' as const,
    priority: 0.6,
  }));

  const pathEntries = PATHS.map((p) => ({
    url: `${base}/paths/${p.slug}/`,
    lastModified: latestModified(...p.stages.flatMap((stage) => stage.items)),
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  const bookEntries = getAllBooks().flatMap((b) => {
    const slugs = [...b.parts.flatMap((part) => part.chapters), ...(b.appendix ?? [])].map((chapter) => chapter.slug);
    const lastModified = latestModified(...slugs);
    return [
      { url: `${base}/books/${b.slug}/`, lastModified, changeFrequency: 'monthly' as const, priority: 0.9 },
      ...b.parts.flatMap((part) =>
        part.chapters.map((ch) => ({
          url: `${base}/books/${b.slug}/${ch.slug}/`,
          lastModified: latestModified(ch.slug),
          changeFrequency: 'monthly' as const,
          priority: 0.8,
        }))
      ),
      ...(b.appendix ?? []).map((ch) => ({
        url: `${base}/books/${b.slug}/${ch.slug}/`,
        lastModified: latestModified(ch.slug),
        changeFrequency: 'monthly' as const,
        priority: 0.8,
      })),
    ];
  });

  const siteModified = latestModified(...posts.map((post) => post.slug));
  return [
    { url: `${base}/`, lastModified: siteModified, changeFrequency: 'daily', priority: 1 },
    { url: `${base}/books/`, lastModified: siteModified, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/library/`, lastModified: siteModified, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/catalog/`, lastModified: siteModified, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/paths/`, lastModified: siteModified, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/archive/`, lastModified: siteModified, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${base}/tags/`, lastModified: siteModified, changeFrequency: 'weekly', priority: 0.5 },
    { url: `${base}/categories/`, lastModified: siteModified, changeFrequency: 'weekly', priority: 0.5 },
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
