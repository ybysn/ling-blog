import type { Book } from '@/lib/books';

/** 《庄子》：依固定数字底本组织的完整原文。 */
export const zhuangziBook: Book = {
  slug: 'zhuangzi',
  title: '庄子',
  subtitle: '内篇七 · 外篇十五 · 杂篇十一',
  category: '中国古典文学',
  kind: 'source',
  audience: '适合阅读完整《庄子》的读者。三十三篇依通行郭象本篇次排列，内外杂篇的传统归属不混为一谈。',
  preface: [
    '《庄子》以寓言、重言与卮言展开思想，三十三篇并非同一时期、同一作者的一次写作。',
    '本馆依通行郭象本篇次收录三十三篇，异文与正文分开；不把外杂篇一概称作庄周亲著。',
  ],
  references: [
    { title: '庄子（中文维基文库固定修订）', author: '庄周及其后学', note: '逐篇来源、传统字形、异文与校对边界见 zhuangzi.json' },
  ],
  parts: [
    {
      title: '内篇',
      chapters: [
        { slug: 'zhuangzi-01', title: '逍遥游' },
        { slug: 'zhuangzi-02', title: '齐物论' },
        { slug: 'zhuangzi-03', title: '养生主' },
        { slug: 'zhuangzi-04', title: '人间世' },
        { slug: 'zhuangzi-05', title: '德充符' },
        { slug: 'zhuangzi-06', title: '大宗师' },
        { slug: 'zhuangzi-07', title: '应帝王' },
      ],
    },
    {
      title: '外篇',
      chapters: [
        { slug: 'zhuangzi-08', title: '骈拇' },
        { slug: 'zhuangzi-09', title: '马蹄' },
        { slug: 'zhuangzi-10', title: '胠箧' },
        { slug: 'zhuangzi-11', title: '在宥' },
        { slug: 'zhuangzi-12', title: '天地' },
        { slug: 'zhuangzi-13', title: '天道' },
        { slug: 'zhuangzi-14', title: '天运' },
        { slug: 'zhuangzi-15', title: '刻意' },
        { slug: 'zhuangzi-16', title: '缮性' },
        { slug: 'zhuangzi-17', title: '秋水' },
        { slug: 'zhuangzi-18', title: '至乐' },
        { slug: 'zhuangzi-19', title: '达生' },
        { slug: 'zhuangzi-20', title: '山木' },
        { slug: 'zhuangzi-21', title: '田子方' },
        { slug: 'zhuangzi-22', title: '知北游' },
      ],
    },
    {
      title: '杂篇',
      chapters: [
        { slug: 'zhuangzi-23', title: '庚桑楚' },
        { slug: 'zhuangzi-24', title: '徐无鬼' },
        { slug: 'zhuangzi-25', title: '则阳' },
        { slug: 'zhuangzi-26', title: '外物' },
        { slug: 'zhuangzi-27', title: '寓言' },
        { slug: 'zhuangzi-28', title: '让王' },
        { slug: 'zhuangzi-29', title: '盗跖' },
        { slug: 'zhuangzi-30', title: '说剑' },
        { slug: 'zhuangzi-31', title: '渔父' },
        { slug: 'zhuangzi-32', title: '列御寇' },
        { slug: 'zhuangzi-33', title: '天下' },
      ],
    },
  ],
};
