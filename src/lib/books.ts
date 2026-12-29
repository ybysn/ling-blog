export interface ChapterRef {
  /** 对应 content/posts/<slug>.md */
  slug: string;
  /** 章标题，缺省用文章原题 */
  title?: string;
  /** 章号显示，缺省自动编号 */
  label?: string;
}

export interface Part {
  title: string;
  subtitle?: string;
  chapters: ChapterRef[];
}

export interface Book {
  slug: string;
  title: string;
  /** 原典按作品篇次阅读，与文学史、教材导读相区分。 */
  kind?: 'source';
  /** 建设状态：不完整的书目标注"建设中" */
  status?: 'wip';
  subtitle: string;
  /** 所属子馆 category，用于分馆/书架 */
  category: string;
  /** 前言，支持多段 */
  preface: string[];
  /** 适合谁读、怎么读 */
  audience: string;
  /** 主要参考的真实书目 */
  references: { title: string; author?: string; note?: string }[];
  parts: Part[];
  /** 附录条目（与正文章一样来自 posts，但不编号） */
  appendix?: ChapterRef[];
}

export interface ResolvedChapter {
  book: Book;
  part: Part;
  partIndex: number;
  chapterIndex: number;
  /** 全书连续编号（从 1 开始，附录为 A/B/...） */
  number: string;
  slug: string;
  title: string;
  partTitle: string;
}

/** 拉平为有序章节列表（不含附录） */
export function flattenChapters(book: Book): ResolvedChapter[] {
  const out: ResolvedChapter[] = [];
  let n = 0;
  book.parts.forEach((part, pi) => {
    part.chapters.forEach((ch, ci) => {
      n += 1;
      out.push({
        book,
        part,
        partIndex: pi,
        chapterIndex: ci,
        number: String(n),
        slug: ch.slug,
        title: ch.title ?? ch.slug,
        partTitle: part.title,
      });
    });
  });
  return out;
}

export function getChapterCount(book: Book): number {
  return book.parts.reduce((s, p) => s + p.chapters.length, 0);
}

export function bookUnit(book: Book): '章' | '篇' {
  return book.kind === 'source' ? '篇' : '章';
}

/** 全书的章节 slug -> 定位信息 */
export function findChapter(book: Book, slug: string): ResolvedChapter | null {
  return flattenChapters(book).find((c) => c.slug === slug) ?? null;
}

export function getAdjacentChapters(
  book: Book,
  slug: string
): { prev: ResolvedChapter | null; next: ResolvedChapter | null; self: ResolvedChapter | null } {
  const all = flattenChapters(book);
  const idx = all.findIndex((c) => c.slug === slug);
  if (idx === -1) return { prev: null, next: null, self: null };
  return {
    prev: idx > 0 ? all[idx - 1] : null,
    next: idx + 1 < all.length ? all[idx + 1] : null,
    self: all[idx],
  };
}
