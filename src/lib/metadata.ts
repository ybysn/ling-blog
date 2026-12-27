import type { Metadata } from 'next';
import { SITE, SOCIAL_IMAGE } from './site';

/** 集合页与动态详情页共用同一套 canonical 和社交卡片语义。 */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const canonical = path.startsWith('/') ? path : `/${path}`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${title} · ${SITE.name}`,
      description,
      type: 'website',
      url: canonical,
      images: [SOCIAL_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} · ${SITE.name}`,
      description,
      images: [SOCIAL_IMAGE.url],
    },
  };
}
