import type { Book } from '@/lib/books';

/** 《郁达夫小说三篇》：固定修订的现代公版作品全文。 */
export const yudafufictionBook: Book = {
  slug: 'yudafu-fiction',
  title: '郁达夫小说三篇',
  subtitle: '《沉沦》《南迁》《银灰色的死》',
  category: '中国现当代文学',
  kind: 'source',
  audience: '三篇独立小说按固定底本阅读，保留原章节和底本结构，不冒充初版小说集全帙。',
  preface: [
    '自叙传小说的个人经验、感伤语调与异域空间需要连同章节形式阅读。本馆独立保存《沉沦》《南迁》《银灰色的死》三篇，不将三篇合称初版全书。',
    '每篇均保留固定来源、传统字形与版本边界；文学史导读另设入口，不替代原作。',
  ],
  references: [
    { title: '郁达夫小说三篇（中文维基文库固定修订）', author: '郁达夫', note: '逐篇来源、传统字形与校对边界见 yudafu-fiction.json' },
  ],
  parts: [
    {
      title: '郁达夫小说三篇',
      chapters: [
        { slug: 'yudafu-01', title: '沉沦' },
        { slug: 'yudafu-02', title: '南迁' },
        { slug: 'yudafu-03', title: '银灰色的死' },
      ],
    },
  ],
};
