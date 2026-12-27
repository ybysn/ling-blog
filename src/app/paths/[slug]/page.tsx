import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ClockCircleOutlined } from '@ant-design/icons';
import { PATHS, getPathBySlug, resolvePath } from '@/lib/paths';
import { getDivision } from '@/lib/library';
import { getCanonicalPostPath } from '@/lib/book-registry';
import { pageMetadata } from '@/lib/metadata';

export function generateStaticParams() {
  return PATHS.map((p) => ({ slug: p.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const path = getPathBySlug(params.slug);
  if (!path) return {};
  return pageMetadata({
    title: `${path.title} · 阅读路径`,
    description: path.description,
    path: `/paths/${path.slug}/`,
  });
}

export default function PathDetailPage({ params }: { params: { slug: string } }) {
  const raw = getPathBySlug(params.slug);
  if (!raw) notFound();
  const { path, stages, total } = resolvePath(raw);
  const division = getDivision(path.division);
  const minutes = stages.reduce(
    (n, s) => n + s.items.reduce((m, p) => m + p.readingTime, 0),
    0
  );

  let step = 0;

  return (
    <div className="container collection-page">
      <header className="page-head">
        <div className="crumb">
          <Link href="/paths/">← 全部阅读路径</Link>
        </div>
        <div className="path-hero-meta">
          <span className="path-card-level">{path.level}</span>
          {division && (
            <Link href={`/library/${division.id}/`} className="path-hero-division">
              {division.name}分馆
            </Link>
          )}
          <span className="path-hero-stat">
            {stages.length} 个阶段 · {total} 件馆藏 · 约 {minutes} 分钟
          </span>
        </div>
        <h1>{path.title}</h1>
        <p className="path-hero-sub">{path.subtitle}</p>
        <p>{path.description}</p>
      </header>

      <div className="path-stages">
        {stages.map((stage, i) => (
          <section key={stage.title} className="path-stage">
            <div className="path-stage-head">
              <span className="path-stage-index">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <h2 className="path-stage-title">{stage.title}</h2>
                <p className="path-stage-desc">{stage.description}</p>
              </div>
            </div>
            <ol className="path-stage-items">
              {stage.items.map((p) => {
                step += 1;
                return (
                  <li key={p.slug} className="path-item">
                    <span className="path-item-step">{step}</span>
                    <div className="path-item-body">
                      <Link href={getCanonicalPostPath(p.slug)} className="path-item-title">
                        {p.title}
                      </Link>
                      <p className="path-item-desc">{p.description}</p>
                      <div className="path-item-meta">
                        <span>{p.category}</span>
                        <span className="dot" />
                        <span>
                          <ClockCircleOutlined /> 约 {p.readingTime} 分钟
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>

      <div className="sublib-foot">
        <Link href="/paths/">← 全部阅读路径</Link>
        <span className="sep">·</span>
        <Link href="/catalog/">总索引</Link>
      </div>
    </div>
  );
}
