import type { Book } from '@/lib/books';

/** 《彷徨》十一篇全文；直接录入文本与校对状态如实标明。 */
export const panghuangBook: Book = {
  slug: 'panghuang',
  title: '彷徨',
  kind: 'source',
  subtitle: '鲁迅小说集：从《祝福》到《在酒楼上》，十一篇全文依序阅读',
  category: '中国现当代文学',
  audience: '希望直接阅读《彷徨》十一篇小说的读者。保留原书篇序、章内标题与原落款，并区分作品原文、数字整理状态和文学史导读。',
  preface: [
    '《彷徨》收《祝福》《在酒楼上》《幸福的家庭》《肥皂》《长明灯》《示众》《高老夫子》《孤独者》《伤逝》《弟兄》《离婚》十一篇。本馆依底本总目录重新组织为可直接阅读的原典书目。',
    '每篇小说独立成页，章内标题与落款随正文保留。文学史对看客、知识分子与妇女命运的讨论，只能作为进入作品的辅助，不能取代小说本身。',
    '当前底本为中文维基文库直接录入文本，未统一绑定扫描底本，总页亦标示有限的校对程度。本馆核验了目录、段落追溯和固定修订，但不把它说成已完成逐字纸本校勘的定本。',
  ],
  references: [
    { title: '彷徨', author: '鲁迅；中文维基文库数字整理', note: '本馆数字底本；逐篇固定修订见来源清单' },
    { title: '彷徨（1928年北新书局本）', author: '鲁迅', note: '后续核对初版篇序、字形与正文的公版扫描参照' },
    { title: '鲁迅全集 第二卷（1948年）', author: '鲁迅', note: '后续版本比校参考，不与当前直接录入文本静默混拼' },
  ],
  parts: [
    { title: '彷徨 · 十一篇', subtitle: '依底本总目录排列，共 11 篇小说', chapters: [
      { slug: 'panghuang-01', title: '祝福' },
      { slug: 'panghuang-02', title: '弟兄' },
      { slug: 'panghuang-03', title: '离婚' },
      { slug: 'panghuang-04', title: '幸福的家庭' },
      { slug: 'panghuang-05', title: '伤逝' },
      { slug: 'panghuang-06', title: '长明灯' },
      { slug: 'panghuang-07', title: '孤独者' },
      { slug: 'panghuang-08', title: '高老夫子' },
      { slug: 'panghuang-09', title: '示众' },
      { slug: 'panghuang-10', title: '肥皂' },
      { slug: 'panghuang-11', title: '在酒楼上' },
    ]},
  ],
};
