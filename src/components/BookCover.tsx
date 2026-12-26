import React from 'react';
import type { Book } from '@/lib/books';

interface Props {
  book: Book;
  className?: string;
}

/** 纯 CSS / SVG 书籍封面：新增书籍时沿用统一的装帧语言。 */
export default function BookCover({ book, className = '' }: Props) {
  return (
    <div className={`edition-book ${className}`} aria-label={`《${book.title}》封面`}>
      <div className="edition-book-pages" aria-hidden="true" />
      <div className="edition-book-spine" aria-hidden="true">
        <span>凌 · 图书馆</span>
        <i />
        <span>LING LIBRARY</span>
      </div>
      <div className="edition-book-face">
        <div className="edition-cover-top">
          <span>凌 · 图书馆</span>
          <span>LL — 001</span>
        </div>
        <svg className="edition-cover-diagram" viewBox="0 0 280 210" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="edition-line" x1="20" y1="30" x2="250" y2="185" gradientUnits="userSpaceOnUse">
              <stop stopColor="#B9C6FF" />
              <stop offset="1" stopColor="#82E5D1" />
            </linearGradient>
          </defs>
          <g stroke="url(#edition-line)" strokeWidth="1.1" opacity=".72">
            <path d="M140 32 84 84M140 32l56 52M84 84l-34 54M84 84l38 54M196 84l-38 54M196 84l34 54M50 138l34 40M122 138l-38 40M122 138l38 40M158 138l-38 40M158 138l38 40M230 138l-34 40" />
            <path d="M24 24h52v30H24zM204 158h52v30h-52z" opacity=".45" />
            <path d="M38 39h24M38 46h13M218 173h24M218 180h13" opacity=".7" />
          </g>
          <g fill="#10182E" stroke="#AEBEFF" strokeWidth="1.4">
            {[['140', '32'], ['84', '84'], ['196', '84'], ['50', '138'], ['122', '138'], ['158', '138'], ['230', '138'], ['84', '178'], ['160', '178'], ['196', '178']].map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="5" />)}
          </g>
          <circle cx="140" cy="32" r="2" fill="#D8F8EC" />
          <circle cx="196" cy="84" r="2" fill="#D8F8EC" />
        </svg>
        <div className="edition-cover-title">
          <span className="edition-cover-category">计算机科学 · 基础理论</span>
          <strong>{book.title}</strong>
          <span>DATA STRUCTURES<br />& ALGORITHMS</span>
        </div>
        <div className="edition-cover-bottom">
          <span>{book.parts.length} 部 / 完整知识路径</span>
          <span>弋凌 编</span>
        </div>
      </div>
    </div>
  );
}
