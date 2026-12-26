import type { PostMeta } from './posts';

/* ==========================================================================
   图书馆模型
   分馆（division）→ 书架（shelf）→ 子馆（category）→ 条目（post）
   ========================================================================== */

export interface Division {
  id: 'computer' | 'literature';
  name: string;
  short: string;
  description: string;
  /** 书架：把若干子馆（分类）按主题聚成一组 */
  shelves: { name: string; categories: string[] }[];
}

export interface SubLibrary {
  category: string;
  division: Division['id'];
  description: string;
}

export const DIVISIONS: Division[] = [
  {
    id: 'computer',
    name: '计算机科学',
    short: '计算机',
    description:
      '从门电路到分布式系统：计算机组成、数据结构与算法、操作系统、网络、数据库、语言与运行时、前端、系统设计、云原生、信息安全、AI 工程与工程实践。',
    shelves: [
      { name: '理论与基础', categories: ['计算机基础', '数据结构与算法'] },
      { name: '系统与底层', categories: ['操作系统', '网络与协议', '数据库'] },
      { name: '语言与界面', categories: ['编程语言', '前端开发'] },
      {
        name: '架构与工程',
        categories: ['系统设计', '云原生', '信息安全', 'AI 工程', '工程实践'],
      },
    ],
  },
  {
    id: 'literature',
    name: '中国文学',
    short: '文学',
    description:
      '从《诗经》《楚辞》到明清小说，从鲁迅到莫言：古典文学与现当代文学两条主线，按文体、流派与代表作家展开。',
    shelves: [{ name: '文学', categories: ['中国古典文学', '中国现当代文学'] }],
  },
];

export const SUBLIBRARIES: Record<string, SubLibrary> = {
  网络与协议: {
    category: '网络与协议',
    division: 'computer',
    description: 'HTTP、TCP/IP、DNS、TLS、路由与代理的原理与排查笔记。',
  },
  操作系统: {
    category: '操作系统',
    division: 'computer',
    description: '进程、线程、内存、文件系统、并发与 Linux 内核机制。',
  },
  数据库: {
    category: '数据库',
    division: 'computer',
    description: 'MySQL 索引与事务、Redis、关系代数与查询优化。',
  },
  数据结构与算法: {
    category: '数据结构与算法',
    division: 'computer',
    description: '排序、图论、树、字符串、动态规划与算法导论专题。',
  },
  计算机基础: {
    category: '计算机基础',
    division: 'computer',
    description: '计算机组成、编译原理、数值表示与体系结构。',
  },
  工程实践: {
    category: '工程实践',
    division: 'computer',
    description: 'Git、正则、测试、API 设计、代码评审与发布实践。',
  },
  前端开发: {
    category: '前端开发',
    division: 'computer',
    description: '浏览器渲染、事件循环、React、CSS 布局与 TypeScript。',
  },
  编程语言: {
    category: '编程语言',
    division: 'computer',
    description: 'Python、Java、Go、Rust 与 JavaScript 的语言机制与运行时。',
  },
  系统设计: {
    category: '系统设计',
    division: 'computer',
    description: '缓存、限流、消息队列、分布式锁与一致性模型。',
  },
  信息安全: {
    category: '信息安全',
    division: 'computer',
    description: 'XSS、CSRF、SQL 注入、密码存储与 OAuth。',
  },
  云原生: {
    category: '云原生',
    division: 'computer',
    description: 'Kubernetes、CI/CD、可观测性与十二要素应用。',
  },
  'AI 工程': {
    category: 'AI 工程',
    division: 'computer',
    description: 'Transformer、RAG、Prompt 工程、工具调用与向量检索。',
  },
  中国古典文学: {
    category: '中国古典文学',
    division: 'literature',
    description: '诗经、楚辞、唐诗、宋词、元曲与明清小说的导读笔记。',
  },
  中国现当代文学: {
    category: '中国现当代文学',
    division: 'literature',
    description: '鲁迅、沈从文、张爱玲、汪曾祺、朦胧诗、先锋小说与当代文学。',
  },
};

export function getDivision(id: string): Division | undefined {
  return DIVISIONS.find((d) => d.id === id);
}

export function getDivisionOfCategory(category: string): Division | undefined {
  const sub = SUBLIBRARIES[category];
  return sub ? getDivision(sub.division) : undefined;
}

export function getSubLibraryDescription(category: string): string {
  return SUBLIBRARIES[category]?.description ?? '该子馆下的全部条目。';
}

export function getDivisionPosts(posts: PostMeta[], id: Division['id']): PostMeta[] {
  return posts.filter((p) => SUBLIBRARIES[p.category]?.division === id);
}

/* --------------------------------- 拼音索引 -------------------------------- */

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export interface IndexGroup {
  letter: string;
  posts: PostMeta[];
}

/** 按标题首字的拼音首字母分组（A–Z），非字母开头归入 # */
export function groupByPinyin(posts: PostMeta[], firstLetter: (text: string) => string): IndexGroup[] {
  const map = new Map<string, PostMeta[]>();
  for (const post of posts) {
    let letter = '#';
    try {
      const raw = firstLetter(post.title).trim().toUpperCase();
      if (raw && /^[A-Z]/.test(raw)) letter = raw[0];
    } catch {
      letter = '#';
    }
    const list = map.get(letter) ?? [];
    list.push(post);
    map.set(letter, list);
  }
  const groups: IndexGroup[] = [];
  for (const letter of LETTERS) {
    const list = map.get(letter);
    if (list && list.length) {
      list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
      groups.push({ letter, posts: list });
    }
  }
  const rest = map.get('#');
  if (rest && rest.length) {
    rest.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    groups.push({ letter: '#', posts: rest });
  }
  return groups;
}
