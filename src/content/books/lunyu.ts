import type { Book } from '@/lib/books';

/** 《论语》：依固定数字底本组织的完整原文。 */
export const lunyuBook: Book = {
  slug: 'lunyu',
  title: '论语',
  subtitle: '二十篇 · 原典全文',
  category: '中国古典文学',
  kind: 'source',
  audience: '适合从原句进入先秦诸子与语录体文章的读者。二十篇依固定底本顺读，章次与异文另行标明。',
  preface: [
    '《论语》以短章记言，篇内章次是阅读的秩序，不是后人另加的故事。',
    '本馆依今本二十篇收录原文；来源页的研究引文不混作孔子及弟子之语。',
  ],
  references: [
    { title: '论语（中文维基文库固定修订）', author: '孔子弟子及再传弟子辑录', note: '逐篇来源、传统字形、异文与校对边界见 lunyu.json' },
  ],
  parts: [
    {
      title: '二十篇',
      chapters: [
        { slug: 'lunyu-01', title: '学而第一' },
        { slug: 'lunyu-02', title: '为政第二' },
        { slug: 'lunyu-03', title: '八佾第三' },
        { slug: 'lunyu-04', title: '里仁第四' },
        { slug: 'lunyu-05', title: '公冶长第五' },
        { slug: 'lunyu-06', title: '雍也第六' },
        { slug: 'lunyu-07', title: '述而第七' },
        { slug: 'lunyu-08', title: '泰伯第八' },
        { slug: 'lunyu-09', title: '子罕第九' },
        { slug: 'lunyu-10', title: '乡党第十' },
        { slug: 'lunyu-11', title: '先进第十一' },
        { slug: 'lunyu-12', title: '颜渊第十二' },
        { slug: 'lunyu-13', title: '子路第十三' },
        { slug: 'lunyu-14', title: '宪问第十四' },
        { slug: 'lunyu-15', title: '衞灵公第十五' },
        { slug: 'lunyu-16', title: '季氏第十六' },
        { slug: 'lunyu-17', title: '阳货第十七' },
        { slug: 'lunyu-18', title: '微子第十八' },
        { slug: 'lunyu-19', title: '子张第十九' },
        { slug: 'lunyu-20', title: '尧曰第二十' },
      ],
    },
  ],
};
