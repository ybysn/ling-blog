import type { Book } from '@/lib/books';

/** 《朝野新声太平乐府》：固定元刊本卷页转录，不虚构逐曲作品边界。 */
export const taipingBook: Book = {
  slug: 'taiping-yuefu',
  title: '朝野新声太平乐府',
  subtitle: '杨朝英编 · 九卷与前后附属文献',
  category: '中国古典文学',
  kind: 'source',
  audience: '适合查阅元代散曲选本原卷结构的读者。当前为未校对扫描转录的卷页阅读，不是逐曲校勘定本。',
  preface: [
    '《朝野新声太平乐府》以宫调与曲牌保存元代散曲的另一重秩序，卷一至卷五为小令，卷六至卷九为套数。',
    '本馆保存序、目录、姓氏、九卷与后序，共349个固定扫描页；缺字、空页与未校对状态如实标明。',
  ],
  references: [
    { title: '朝野新声太平乐府（四部丛刊本固定扫描转录）', author: '杨朝英 编', note: '349个逐页来源、缺字与校对边界见 taiping.json' },
  ],
  parts: [
    { title: '序、目录与姓氏', chapters: [
        { slug: 'taiping-01', title: '序' },
        { slug: 'taiping-02', title: '目录' },
        { slug: 'taiping-03', title: '姓氏' },
    ] },
    { title: '小令五卷', chapters: [
        { slug: 'taiping-04', title: '卷一' },
        { slug: 'taiping-05', title: '卷二' },
        { slug: 'taiping-06', title: '卷三' },
        { slug: 'taiping-07', title: '卷四' },
        { slug: 'taiping-08', title: '卷五' },
    ] },
    { title: '套数四卷与后序', chapters: [
        { slug: 'taiping-09', title: '卷六' },
        { slug: 'taiping-10', title: '卷七' },
        { slug: 'taiping-11', title: '卷八' },
        { slug: 'taiping-12', title: '卷九' },
        { slug: 'taiping-13', title: '后序' },
    ] },
  ],
};
