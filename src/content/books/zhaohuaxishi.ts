import type { Book } from '@/lib/books';

/** 《朝花夕拾》：小引、十篇回忆散文与后记依原集阅读。 */
export const zhaohuaxishiBook: Book = {
  slug: 'zhaohuaxishi',
  title: '朝花夕拾',
  kind: 'source',
  subtitle: '鲁迅回忆散文集：小引、十篇作品与后记全文，依原集顺序阅读',
  category: '中国现当代文学',
  audience: '希望直接阅读《朝花夕拾》完整作品的读者。十篇散文连同小引与后记收录，保留落款与异文说明，不以课文节选或作品简介代替全文。',
  preface: [
    '《朝花夕拾》收鲁迅回忆童年、求学与师友的十篇散文。本馆依“小引＋十篇散文＋后记”组织为 12 个阅读单元，从《狗·猫·鼠》至《范爱农》，再读后记，保留原集次序。',
    '每篇保留章内标题、落款和底本异文提示。后记图版与来源页现代注释只记录其存在和数量，不把注释混入鲁迅正文，也不复制图像。',
    '当前数字文本未统一绑定扫描底本。本馆核验了目录、逐段追溯与固定修订，明确保留“待逐字核校”的状态，不把全文可读等同于纸本校勘完成。',
  ],
  references: [
    { title: '朝花夕拾', author: '鲁迅；中文维基文库数字整理', note: '本馆数字底本；小引、十篇散文与后记逐篇固定修订见来源清单' },
    { title: '鲁迅全集 第二卷（1948年）', author: '鲁迅', note: '后续比校参照；其扫描索引尚未完成验证，未作为逐字校勘依据' },
    { title: '朝花夕拾（1928年未名社初版）', author: '鲁迅', note: '后续核对初版篇序、图版与文字的公版文献方向' },
  ],
  parts: [
    { title: '朝花夕拾 · 原集', subtitle: '小引、十篇散文与后记，共 12 个阅读单元', chapters: [
      { slug: 'zhaohua-00', title: '小引' },
      { slug: 'zhaohua-01', title: '狗·猫·鼠' },
      { slug: 'zhaohua-02', title: '阿长与《山海经》' },
      { slug: 'zhaohua-03', title: '二十四孝图' },
      { slug: 'zhaohua-04', title: '五猖会' },
      { slug: 'zhaohua-05', title: '无常' },
      { slug: 'zhaohua-06', title: '从百草园到三味书屋' },
      { slug: 'zhaohua-07', title: '父亲的病' },
      { slug: 'zhaohua-08', title: '琐记' },
      { slug: 'zhaohua-09', title: '藤野先生' },
      { slug: 'zhaohua-10', title: '范爱农' },
      { slug: 'zhaohua-11', title: '后记' },
    ]},
  ],
};
