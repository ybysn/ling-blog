import type { PostMeta } from '@/lib/posts';
import { SITE, SITE_URL, SOCIAL_IMAGE } from '@/lib/site';

/** 与页面可见的标题、摘要、日期和所属书目保持一致。 */
export default function ArticleJsonLd({ post, path, book }: { post: PostMeta; path: string; book?: { title: string; path: string } }) {
  const url = new URL(path, SITE_URL).toString();
  const data = {
    '@context': 'https://schema.org',
    '@type': book ? 'TechArticle' : 'Article',
    '@id': `${url}#article`,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    headline: post.title,
    description: post.description,
    image: [new URL(SOCIAL_IMAGE.url, SITE_URL).toString()],
    datePublished: post.date,
    dateModified: post.updated || post.date,
    author: { '@type': 'Person', name: SITE.author },
    publisher: { '@type': 'Organization', name: SITE.title, url: SITE_URL },
    articleSection: post.category,
    keywords: post.tags.join(', '),
    wordCount: post.wordCount,
    inLanguage: 'zh-CN',
    ...(book ? { isPartOf: { '@type': 'Book', name: book.title, url: new URL(book.path, SITE_URL).toString() } } : {}),
  };
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  );
}
