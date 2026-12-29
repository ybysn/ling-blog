import React from 'react';
import type { Book } from '@/lib/books';
import CoverArtwork from './CoverArtwork';

interface Props {
  book: Book;
  className?: string;
}

const COVER_TONES: Record<string, string> = {
  dsa: 'algorithm',
  'operating-systems': 'kernel',
  'computer-networks': 'network',
  'database-systems': 'database',
  'computer-organization': 'hardware',
  'frontend-engineering': 'interface',
  'distributed-systems': 'distributed',
  'llm-engineering': 'model',
  'cloud-native-infrastructure': 'cloud',
  'web-application-security': 'security',
  'programming-languages-and-runtimes': 'language',
  'software-engineering-practice': 'practice',
  'compiler-construction': 'compiler',
  shijing: 'classical',
  chuci: 'classical',
  gushi19: 'classical',
  caozhi: 'classical',
  wenxin: 'classical',
  nahan: 'modern',
  panghuang: 'modern',
  taoyuanming: 'classical',
  zhaohuaxishi: 'modern',
  yecao: 'modern',
  lunyu: 'classical',
  mengzi: 'classical',
  zhuangzi: 'classical',
  shanhaijing: 'classical',
  shishuo: 'classical',
  soushenji: 'classical',
  tangshi300: 'classical',
  songci300: 'classical',
  qianjiashi: 'classical',
  'taiping-yuefu': 'classical',
  shangshijie: 'modern',
  'yudafu-fiction': 'modern',
  yunyou: 'modern',
  'chinese-classical-literature': 'classical',
  'chinese-modern-literature': 'modern',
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
  shijing: 'THE BOOK\nOF SONGS',
  chuci: 'SONGS\nOF CHU',
  gushi19: 'NINETEEN\nOLD POEMS',
  caozhi: 'THE WORKS\nOF CAO ZHI',
  wenxin: 'THE LITERARY MIND\nOF LIU XIE',
  nahan: 'CALL\nTO ARMS',
  panghuang: 'WANDERING',
  taoyuanming: 'THE WORKS\nOF TAO YUANMING',
  zhaohuaxishi: 'DAWN BLOSSOMS\nPLUCKED AT DUSK',
  yecao: 'WILD\nGRASS',
  lunyu: 'THE\nANALECTS',
  mengzi: 'THE WORKS\nOF MENCIUS',
  zhuangzi: 'THE\nZHUANGZI',
  shanhaijing: 'CLASSIC OF MOUNTAINS\nAND SEAS',
  shishuo: 'A NEW ACCOUNT OF\nTALES OF THE WORLD',
  soushenji: 'IN SEARCH\nOF THE SUPERNATURAL',
  tangshi300: 'THREE HUNDRED\nTANG POEMS',
  songci300: 'THREE HUNDRED\nSONG LYRICS',
  qianjiashi: 'POEMS\nFOR LEARNERS',
  'taiping-yuefu': 'SONGS OF THE\nTAIPING ERA',
  shangshijie: 'SHANGSHI\nSTREET',
  'yudafu-fiction': 'THREE STORIES\nBY YU DAFU',
  yunyou: 'WANDERING\nCLOUD',
  'chinese-classical-literature': 'CLASSICAL CHINESE\nLITERATURE',
  'chinese-modern-literature': 'MODERN CHINESE\nLITERATURE',
};

/** 纯 CSS / SVG 书籍封面：书目与阅读页共用同一套装帧语言。 */
export default function BookCover({ book, className = '' }: Props) {
  const english = (COVER_ENGLISH[book.slug] ?? book.slug.replaceAll('-', ' ')).toUpperCase();
  const tone = COVER_TONES[book.slug] ?? 'algorithm';
  return (
    <div className={`edition-book tone-${tone} cover-${book.slug} ${className}`} aria-label={`《${book.title}》封面`} data-cover={book.slug}>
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
          <CoverArtwork slug={book.slug} />
        </svg>
        <div className="edition-cover-title">
          <span className="edition-cover-category">{book.category}</span>
          <strong>{book.title}</strong>
          <span>{english.split('\n').map((line) => <React.Fragment key={line}>{line}<br /></React.Fragment>)}</span>
        </div>
        <div className="edition-cover-bottom">
          <span>{book.parts.length} 部 / {book.kind === 'source' ? '完整原典' : '完整知识路径'}</span>
          <span>弋凌 编</span>
        </div>
      </div>
    </div>
  );
}
