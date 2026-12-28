import type { Book } from '@/lib/books';

/** 《呐喊》通行本：自序加十四篇小说；初版《不周山》另记版本关系。 */
export const nahanBook: Book = {
  slug: 'nahan',
  title: '呐喊',
  kind: 'source',
  subtitle: '鲁迅小说集通行本：自序与十四篇小说全文，逐篇阅读',
  category: '中国现当代文学',
  audience: '希望直接阅读鲁迅《呐喊》自序与十四篇小说，而非只读作品概论的读者。保留章内标题与原落款，同时标明数字底本及尚待核校之处。',
  preface: [
    '《呐喊》收鲁迅早期小说。本馆采用通行本结构：自序加《狂人日记》《孔乙己》《药》《明天》等十四篇小说，逐篇呈现全文，不以名句、故事梗概或文学史评述替代作品。',
    '1923 年初版另收《不周山》，其后改题《补天》并移入《故事新编》。本馆保留这一版本关系，但不把初版十五篇与通行本十四篇混为同一目录。',
    '多数篇目依 1948 年《鲁迅全集》第一卷的扫描转录；《鸭的喜剧》采用 1922 年《妇女杂志》初刊文本，版本来源单独标明。数字页面完整并不等于逐字纸本校勘已完成。',
  ],
  references: [
    { title: '呐喊', author: '鲁迅；中文维基文库数字整理', note: '本馆数字底本；逐篇固定修订与扫描页范围见来源清单' },
    { title: '鲁迅全集 第一卷（1948年）', author: '鲁迅', note: '自序与多数小说的扫描转录来源' },
    { title: '妇女杂志 第八卷第十二号（1922年）', author: '鲁迅', note: '《鸭的喜剧》初刊文本来源，待与全集本比校' },
  ],
  parts: [
    { title: '呐喊 · 通行本', subtitle: '自序与十四篇小说，共 15 个阅读单元', chapters: [
      { slug: 'nahan-00', title: '自序' },
      { slug: 'nahan-01', title: '狂人日记' },
      { slug: 'nahan-02', title: '孔乙己' },
      { slug: 'nahan-03', title: '药' },
      { slug: 'nahan-04', title: '明天' },
      { slug: 'nahan-05', title: '一件小事' },
      { slug: 'nahan-06', title: '头发的故事' },
      { slug: 'nahan-07', title: '风波' },
      { slug: 'nahan-08', title: '故乡' },
      { slug: 'nahan-09', title: '阿Q正传' },
      { slug: 'nahan-10', title: '端午节' },
      { slug: 'nahan-11', title: '白光' },
      { slug: 'nahan-12', title: '兔和猫' },
      { slug: 'nahan-13', title: '鸭的喜剧' },
      { slug: 'nahan-14', title: '社戏' },
    ]},
  ],
};
