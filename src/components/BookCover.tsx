import React from 'react';
import type { Book } from '@/lib/books';

interface Props {
  book: Book;
  className?: string;
}

const COVER_TONES: Record<string, string> = {
  dsa: 'violet',
  'operating-systems': 'blue',
  'computer-networks': 'teal',
  'database-systems': 'amber',
  'computer-organization': 'graphite',
  'frontend-engineering': 'cyan',
  'distributed-systems': 'blue',
  'llm-engineering': 'violet',
  'cloud-native-infrastructure': 'teal',
  'web-application-security': 'graphite',
  'programming-languages-and-runtimes': 'cyan',
  'software-engineering-practice': 'amber',
  'compiler-construction': 'violet',
  'chinese-classical-literature': 'amber',
  'chinese-modern-literature': 'blue',
};

const COVER_ENGLISH: Record<string, string> = {
  dsa: 'DATA STRUCTURES\n& ALGORITHMS',
  'operating-systems': 'OPERATING\nSYSTEMS',
  'computer-networks': 'COMPUTER\nNETWORKS',
  'database-systems': 'DATABASE\nSYSTEMS',
  'computer-organization': 'COMPUTER\nORGANIZATION',
  'frontend-engineering': 'MODERN\nFRONTEND',
  'distributed-systems': 'DISTRIBUTED\nSYSTEMS',
  'llm-engineering': 'LARGE LANGUAGE\nMODEL ENGINEERING',
  'cloud-native-infrastructure': 'CLOUD NATIVE\nINFRASTRUCTURE',
  'web-application-security': 'WEB APPLICATION\nSECURITY',
  'programming-languages-and-runtimes': 'PROGRAMMING\n& RUNTIMES',
  'software-engineering-practice': 'SOFTWARE\nENGINEERING',
  'compiler-construction': 'COMPILER\nCONSTRUCTION',
  'chinese-classical-literature': 'CLASSICAL CHINESE\nLITERATURE',
  'chinese-modern-literature': 'MODERN CHINESE\nLITERATURE',
};

/** 纯 CSS / SVG 书籍封面：书目与阅读页共用同一套装帧语言。 */
export default function BookCover({ book, className = '' }: Props) {
  const english = (COVER_ENGLISH[book.slug] ?? book.slug.replaceAll('-', ' ')).toUpperCase();
  const tone = COVER_TONES[book.slug] ?? 'violet';
  return (
    <div className={`edition-book tone-${tone} ${className}`} aria-label={`《${book.title}》封面`}>
      <div className="edition-book-pages" aria-hidden="true" />
      <div className="edition-book-spine" aria-hidden="true">
        <span>凌 · 图书馆</span>
        <i />
        <span>LING LIBRARY</span>
      </div>
      <div className="edition-book-face">
        <div className="edition-cover-top">
          <span>凌 · 图书馆</span>
          <span>LL — {String(Object.keys(COVER_TONES).indexOf(book.slug) + 1).padStart(3, '0')}</span>
        </div>
        <svg className="edition-cover-diagram" viewBox="0 0 280 210" fill="none" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="1.1" opacity=".65">
            <path d="M140 32 84 84M140 32l56 52M84 84l-34 54M84 84l38 54M196 84l-38 54M196 84l34 54M50 138l34 40M122 138l-38 40M122 138l38 40M158 138l-38 40M158 138l38 40M230 138l-34 40" />
            <path d="M24 24h52v30H24zM204 158h52v30h-52z" opacity=".45" />
            <path d="M38 39h24M38 46h13M218 173h24M218 180h13" opacity=".7" />
          </g>
          <g fill="#fff" stroke="currentColor" strokeWidth="1.4">
            {[['140', '32'], ['84', '84'], ['196', '84'], ['50', '138'], ['122', '138'], ['158', '138'], ['230', '138'], ['84', '178'], ['160', '178'], ['196', '178']].map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="5" />)}
          </g>
        </svg>
        <div className="edition-cover-title">
          <span className="edition-cover-category">{book.category}</span>
          <strong>{book.title}</strong>
          <span>{english.split('\n').map((line) => <React.Fragment key={line}>{line}<br /></React.Fragment>)}</span>
        </div>
        <div className="edition-cover-bottom">
          <span>{book.parts.length} 部 / 完整知识路径</span>
          <span>弋凌 编</span>
        </div>
      </div>
    </div>
  );
}
