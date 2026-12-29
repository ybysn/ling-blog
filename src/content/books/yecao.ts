import type { Book } from '@/lib/books';

/** 《野草》：1927年集子的题辞与二十三篇作品，相关英文序不计入。 */
export const yecaoBook: Book = {
  slug: 'yecao',
  title: '野草',
  kind: 'source',
  subtitle: '鲁迅散文诗集：题辞与二十三篇作品全文，保留原集次序与落款',
  category: '中国现当代文学',
  audience: '希望直接阅读《野草》，而非只读名句或意象解释的读者。题辞与二十三篇依原集排列，扫描来源、底本异文和待核校状态逐篇标明。',
  preface: [
    '本馆依 1927 年《野草》集子收“题辞＋二十三篇”，共 24 个阅读单元。《我的失恋》《复仇》《复仇（其二）》等保持独立篇次，《一觉》为第二十三篇，不把相关篇目合并成摘句选本。',
    '1931 年《〈野草〉英文译本序》属于相关文献，不是 1927 年集子的第二十四篇作品，故不计入这 24 个阅读单元；其来源关系保存在结构化数据中，便于以后另建文献附录。',
    '多数篇目来自 1948 年《鲁迅全集》第一卷扫描转录，题辞来自《野艸》总页。异文、原落款与扫描页信息分别保存；古旧字形和数字校对状态不静默修饰为定本。',
  ],
  references: [
    { title: '野艸', author: '鲁迅；中文维基文库数字整理', note: '总目录与题辞数字底本；固定修订 2572040' },
    { title: '鲁迅全集 第一卷（1948年）', author: '鲁迅', note: '多数作品的扫描转录来源；逐篇页码与修订见来源清单' },
    { title: '《野草》英文译本序', author: '鲁迅，1931年', note: '相关文献，不计入1927年集子的题辞与二十三篇；来源关系存于 yecao.json' },
  ],
  parts: [
    { title: '野草 · 1927年集子', subtitle: '题辞与二十三篇作品，共 24 个阅读单元', chapters: [
      { slug: 'yecao-00', title: '题辞' },
      { slug: 'yecao-01', title: '秋夜' },
      { slug: 'yecao-02', title: '影的告别' },
      { slug: 'yecao-03', title: '求乞者' },
      { slug: 'yecao-04', title: '我的失恋' },
      { slug: 'yecao-05', title: '复仇' },
      { slug: 'yecao-06', title: '复仇（其二）' },
      { slug: 'yecao-07', title: '希望' },
      { slug: 'yecao-08', title: '雪' },
      { slug: 'yecao-09', title: '风筝' },
      { slug: 'yecao-10', title: '好的故事' },
      { slug: 'yecao-11', title: '过客' },
      { slug: 'yecao-12', title: '死火' },
      { slug: 'yecao-13', title: '狗的驳诘' },
      { slug: 'yecao-14', title: '失掉的好地狱' },
      { slug: 'yecao-15', title: '墓碣文' },
      { slug: 'yecao-16', title: '颓败线的颤动' },
      { slug: 'yecao-17', title: '立论' },
      { slug: 'yecao-18', title: '死后' },
      { slug: 'yecao-19', title: '这样的战士' },
      { slug: 'yecao-20', title: '聪明人和傻子和奴才' },
      { slug: 'yecao-21', title: '腊叶' },
      { slug: 'yecao-22', title: '淡淡的血痕中' },
      { slug: 'yecao-23', title: '一觉' },
    ]},
  ],
};
