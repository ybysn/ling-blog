import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { ArrowRightOutlined } from '@ant-design/icons';
import { getAllPaths } from '@/lib/paths';
import { DIVISIONS } from '@/lib/library';

export const metadata: Metadata = pageMetadata({
  title: '阅读路径',
  description: '按主题编排的阅读路线：从入门到进阶，把馆藏串成一条可以照着走的路径。',
  path: '/paths/',
});

export default function PathsPage() {
  const paths = getAllPaths();

  return (
    <div className="container collection-page">
      <header className="page-head">
        <h1>阅读路径</h1>
        <p>
          一条路径是一条有顺序的阅读路线：分若干阶段，每个阶段给出要读的条目。参考学习路线图（roadmap）与课程大纲的写法，
          可以按顺序读，也可以只挑其中一段。
        </p>
      </header>

      {DIVISIONS.map((division) => {
        const list = paths.filter((p) => p.path.division === division.id);
        if (!list.length) return null;
        return (
          <section key={division.id} className="path-block">
            <div className="path-block-head">
              <h2>{division.name}</h2>
              <Link href={`/library/${division.id}/`} className="section-more">
                进入分馆 <ArrowRightOutlined />
              </Link>
            </div>
            <div className="path-grid">
              {list.map(({ path, stages, total }) => (
                <Link key={path.slug} href={`/paths/${path.slug}/`} className="path-card">
                  <div className="path-card-top">
                    <span className="path-card-level">{path.level}</span>
                    <span className="path-card-total">
                      {stages.length} 个阶段 · {total} 件
                    </span>
                  </div>
                  <h3 className="path-card-title">{path.title}</h3>
                  <p className="path-card-sub">{path.subtitle}</p>
                  <p className="path-card-desc">{path.description}</p>
                  <div className="path-card-stages">
                    {stages.map((s, i) => (
                      <span key={s.title} className="path-stage-chip">
                        {i + 1}. {s.title}
                      </span>
                    ))}
                  </div>
                </Link>
              ))}
            </div>
          </section>
        );
      })}

      <div className="sublib-foot">
        <Link href="/library/">按分馆浏览</Link>
        <span className="sep">·</span>
        <Link href="/catalog/">总索引</Link>
      </div>
    </div>
  );
}
