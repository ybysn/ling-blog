import type { Book } from '@/lib/books';

/** 《山海经》：依固定数字底本组织的原文与独立古注。 */
export const shanhaijingBook: Book = {
  slug: 'shanhaijing',
  title: '山海经',
  subtitle: '郭璞序 · 十八经',
  category: '中国古典文学',
  kind: 'source',
  audience: '适合顺读古代山川、异物与神话地名的读者。十八经依底本卷次排列，经文与古注分开。',
  preface: [
    '《山海经》不是一篇贯穿始终的旅行记，山川次第、祠礼与异物记载构成它自己的叙述秩序。',
    '本馆保存郭璞序与十八经；经文夹注分层，图版与底本现代校案不混作经文。',
  ],
  references: [
    { title: '山海经（中文维基文库固定修订）', author: '郭璞', note: '逐篇来源、传统字形、古注与校对边界见 shanhaijing.json' },
  ],
  parts: [
    {
      title: '序',
      chapters: [
        { slug: 'shanhai-00', title: '郭璞序' },
      ],
    },
    {
      title: '五藏山经',
      chapters: [
        { slug: 'shanhai-01', title: '南山经' },
        { slug: 'shanhai-02', title: '西山经' },
        { slug: 'shanhai-03', title: '北山经' },
        { slug: 'shanhai-04', title: '东山经' },
        { slug: 'shanhai-05', title: '中山经' },
      ],
    },
    {
      title: '海外经',
      chapters: [
        { slug: 'shanhai-06', title: '海外南经' },
        { slug: 'shanhai-07', title: '海外西经' },
        { slug: 'shanhai-08', title: '海外北经' },
        { slug: 'shanhai-09', title: '海外东经' },
      ],
    },
    {
      title: '海内经',
      chapters: [
        { slug: 'shanhai-10', title: '海内南经' },
        { slug: 'shanhai-11', title: '海内西经' },
        { slug: 'shanhai-12', title: '海内北经' },
        { slug: 'shanhai-13', title: '海内东经' },
      ],
    },
    {
      title: '大荒经与海内经',
      chapters: [
        { slug: 'shanhai-14', title: '大荒东经' },
        { slug: 'shanhai-15', title: '大荒南经' },
        { slug: 'shanhai-16', title: '大荒西经' },
        { slug: 'shanhai-17', title: '大荒北经' },
        { slug: 'shanhai-18', title: '海内经' },
      ],
    },
  ],
};
