import type { Book } from '@/lib/books';

/** 《搜神记》：依固定数字底本组织的原文与独立古注。 */
export const soushenjiBook: Book = {
  slug: 'soushenji',
  title: '搜神记',
  subtitle: '干宝序 · 今本二十卷',
  category: '中国古典文学',
  kind: 'source',
  audience: '适合顺读六朝志怪故事的读者。依今本二十卷排列，保留原序与卷内段落，不虚构亡佚卷次。',
  preface: [
    '《搜神记》的今本经历了后世辑录与传刻，不能把今存二十卷直接称为原本三十卷。',
    '本馆依固定底本保存干宝序与今本二十卷，版本边界随各页标出。',
  ],
  references: [
    { title: '搜神记（中文维基文库固定修订）', author: '干宝', note: '逐篇来源、传统字形、古注与校对边界见 soushenji.json' },
  ],
  parts: [
    {
      title: '序',
      chapters: [
        { slug: 'soushen-00', title: '序' },
      ],
    },
    {
      title: '今本二十卷',
      chapters: [
        { slug: 'soushen-01', title: '第1卷' },
        { slug: 'soushen-02', title: '第2卷' },
        { slug: 'soushen-03', title: '第3卷' },
        { slug: 'soushen-04', title: '第4卷' },
        { slug: 'soushen-05', title: '第5卷' },
        { slug: 'soushen-06', title: '第6卷' },
        { slug: 'soushen-07', title: '第7卷' },
        { slug: 'soushen-08', title: '第8卷' },
        { slug: 'soushen-09', title: '第9卷' },
        { slug: 'soushen-10', title: '第10卷' },
        { slug: 'soushen-11', title: '第11卷' },
        { slug: 'soushen-12', title: '第12卷' },
        { slug: 'soushen-13', title: '第13卷' },
        { slug: 'soushen-14', title: '第14卷' },
        { slug: 'soushen-15', title: '第15卷' },
        { slug: 'soushen-16', title: '第16卷' },
        { slug: 'soushen-17', title: '第17卷' },
        { slug: 'soushen-18', title: '第18卷' },
        { slug: 'soushen-19', title: '第19卷' },
        { slug: 'soushen-20', title: '第20卷' },
      ],
    },
  ],
};
