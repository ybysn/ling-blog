import type { Metadata } from 'next';
import React from 'react';
import { AntdRegistry } from '@ant-design/nextjs-registry';
import Providers from '@/components/Providers';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { SITE, SITE_URL, SOCIAL_IMAGE } from '@/lib/site';
import '@/styles/global.css';
import '@/styles/apple.css';
import '@/styles/collections.css';
import '@/styles/accessibility.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE.title,
    template: `%s · ${SITE.name}`,
  },
  description: SITE.description,
  keywords: SITE.keywords,
  authors: [{ name: SITE.author }],
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/icon-192.png', type: 'image/png', sizes: '192x192' },
      { url: '/icon-512.png', type: 'image/png', sizes: '512x512' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  alternates: { canonical: '/' },
  openGraph: {
    title: SITE.title,
    description: SITE.description,
    type: 'website',
    locale: 'zh_CN',
    url: '/',
    siteName: SITE.title,
    images: [SOCIAL_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE.title,
    description: SITE.description,
    images: [SOCIAL_IMAGE.url],
  },
};

/* 首帧读取主题，避免暗色模式闪烁 */
const themeInitScript = `(function(){try{var k='ling-blog-theme';var s=localStorage.getItem(k);var m=s||(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.setAttribute('data-theme',m);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <a className="skip-link" href="#main-content">跳到主要内容</a>
        <AntdRegistry>
          <Providers>
            <Header />
            <main id="main-content" className="site-main" tabIndex={-1}>{children}</main>
            <Footer />
          </Providers>
        </AntdRegistry>
      </body>
    </html>
  );
}
