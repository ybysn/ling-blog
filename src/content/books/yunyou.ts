import type { Book } from '@/lib/books';

/** 《云游》：依1932年初版扫描目录恢复的徐志摩原创诗。 */
export const yunyouBook: Book = {
  slug: 'yunyou',
  title: '云游',
  subtitle: '徐志摩原创11首 · 1932年初版扫描转录',
  category: '中国现当代文学',
  kind: 'source',
  audience: '适合依初版目录顺读徐志摩晚期诗歌的读者。原目录两篇历史译作与陆小曼序不混入原创正文。',
  preface: [
    '《云游》在云影、车轨与旅途之中展开节奏，也保存诗人晚期更为复杂的内在经验。',
    '本馆按1932年7月新月书店初版扫描目录恢复十三项篇界，收十一首原创诗；两篇历史译作和第三方序言只记录目录身份。',
  ],
  references: [
    { title: '云游（中文维基文库固定扫描转录）', author: '徐志摩', note: '逐页固定修订、质量标记、诗行与排除项见 xuzhimo.json' },
  ],
  parts: [
    { title: '云游', chapters: [
        { slug: 'yunyou-01', title: '云游' },
        { slug: 'yunyou-02', title: '火车禽住轨' },
        { slug: 'yunyou-03', title: '你去' },
        { slug: 'yunyou-04', title: '在病中' },
        { slug: 'yunyou-05', title: '雁儿们' },
        { slug: 'yunyou-06', title: '鲤跳' },
        { slug: 'yunyou-07', title: '别𱠶我，疼' },
        { slug: 'yunyou-08', title: '领罪' },
        { slug: 'yunyou-09', title: '难忘' },
        { slug: 'yunyou-10', title: '一九三〇年春' },
        { slug: 'yunyou-11', title: '爱的灵感' },
    ] },
  ],
};
