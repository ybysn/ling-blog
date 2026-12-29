import type { Book } from '@/lib/books';

/** 《世说新语》：依固定数字底本组织的原文与独立古注。 */
export const shishuoBook: Book = {
  slug: 'shishuo',
  title: '世说新语',
  subtitle: '六卷三十六门 · 正文与刘孝标注',
  category: '中国古典文学',
  kind: 'source',
  audience: '适合逐门阅读汉魏六朝人物言行的读者。各则依底本次序排列，刘孝标注随则另列。',
  preface: [
    '《世说新语》以门类组织人物片段，一则的简短对话须放回该门与前后则中阅读。',
    '本馆保存二序与三十六门正文，刘孝标注逐则分离，不把注文冒充刘义庆原作。',
  ],
  references: [
    { title: '世说新语（中文维基文库固定修订）', author: '刘应登、袁褧', note: '逐篇来源、传统字形、古注与校对边界见 shishuo.json' },
  ],
  parts: [
    {
      title: '序',
      chapters: [
        { slug: 'shishuo-00', title: '刘应登序、袁褧序' },
      ],
    },
    {
      title: '上卷上',
      chapters: [
        { slug: 'shishuo-01', title: '德行' },
        { slug: 'shishuo-02', title: '言语' },
        { slug: 'shishuo-03', title: '政事' },
        { slug: 'shishuo-04', title: '文学' },
      ],
    },
    {
      title: '上卷下',
      chapters: [
        { slug: 'shishuo-05', title: '方正' },
        { slug: 'shishuo-06', title: '雅量' },
        { slug: 'shishuo-07', title: '识鉴' },
        { slug: 'shishuo-08', title: '赏誉' },
        { slug: 'shishuo-09', title: '品藻' },
        { slug: 'shishuo-10', title: '规箴' },
      ],
    },
    {
      title: '中卷上',
      chapters: [
        { slug: 'shishuo-11', title: '捷悟' },
        { slug: 'shishuo-12', title: '夙惠' },
        { slug: 'shishuo-13', title: '豪爽' },
        { slug: 'shishuo-14', title: '容止' },
        { slug: 'shishuo-15', title: '自新' },
        { slug: 'shishuo-16', title: '企羡' },
      ],
    },
    {
      title: '中卷下',
      chapters: [
        { slug: 'shishuo-17', title: '伤逝' },
        { slug: 'shishuo-18', title: '栖逸' },
        { slug: 'shishuo-19', title: '贤媛' },
        { slug: 'shishuo-20', title: '术解' },
        { slug: 'shishuo-21', title: '巧蓺' },
      ],
    },
    {
      title: '下卷上',
      chapters: [
        { slug: 'shishuo-22', title: '宠礼' },
        { slug: 'shishuo-23', title: '任诞' },
        { slug: 'shishuo-24', title: '简傲' },
        { slug: 'shishuo-25', title: '排调' },
        { slug: 'shishuo-26', title: '轻诋' },
        { slug: 'shishuo-27', title: '假谲' },
        { slug: 'shishuo-28', title: '黜免' },
      ],
    },
    {
      title: '下卷下',
      chapters: [
        { slug: 'shishuo-29', title: '俭啬' },
        { slug: 'shishuo-30', title: '汰侈' },
        { slug: 'shishuo-31', title: '忿狷' },
        { slug: 'shishuo-32', title: '谗险' },
        { slug: 'shishuo-33', title: '尤悔' },
        { slug: 'shishuo-34', title: '纰漏' },
        { slug: 'shishuo-35', title: '惑溺' },
        { slug: 'shishuo-36', title: '仇隟' },
      ],
    },
  ],
};
