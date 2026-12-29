import type { Book } from '@/lib/books';

/** 《孟子》：依固定数字底本组织的完整原文。 */
export const mengziBook: Book = {
  slug: 'mengzi',
  title: '孟子',
  subtitle: '七篇十四卷 · 原典全文',
  category: '中国古典文学',
  kind: 'source',
  audience: '适合在《论语》之后阅读对话体诸子文章的读者。七篇各分上下，共十四卷，保留原有论辩场景与篇次。',
  preface: [
    '《孟子》的文章在问答中展开，不能把一句回答从论辩语境里孤立出来。',
    '本馆依七篇十四卷组织全文，保留对话的自然段与固定修订。',
  ],
  references: [
    { title: '孟子（中文维基文库固定修订）', author: '孟子及其弟子等', note: '逐篇来源、传统字形、异文与校对边界见 mengzi.json' },
  ],
  parts: [
    {
      title: '梁惠王',
      chapters: [
        { slug: 'mengzi-01', title: '梁惠王上' },
        { slug: 'mengzi-02', title: '梁惠王下' },
      ],
    },
    {
      title: '公孙丑',
      chapters: [
        { slug: 'mengzi-03', title: '公孙丑上' },
        { slug: 'mengzi-04', title: '公孙丑下' },
      ],
    },
    {
      title: '滕文公',
      chapters: [
        { slug: 'mengzi-05', title: '滕文公上' },
        { slug: 'mengzi-06', title: '滕文公下' },
      ],
    },
    {
      title: '离娄',
      chapters: [
        { slug: 'mengzi-07', title: '离娄上' },
        { slug: 'mengzi-08', title: '离娄下' },
      ],
    },
    {
      title: '万章',
      chapters: [
        { slug: 'mengzi-09', title: '万章上' },
        { slug: 'mengzi-10', title: '万章下' },
      ],
    },
    {
      title: '告子',
      chapters: [
        { slug: 'mengzi-11', title: '告子上' },
        { slug: 'mengzi-12', title: '告子下' },
      ],
    },
    {
      title: '尽心',
      chapters: [
        { slug: 'mengzi-13', title: '尽心上' },
        { slug: 'mengzi-14', title: '尽心下' },
      ],
    },
  ],
};
