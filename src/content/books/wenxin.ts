import type { Book } from '@/lib/books';

/** 《文心雕龙》原典：十卷五十篇，正文与赞曰分列，版本提示另存。 */
export const wenxinBook: Book = {
  slug: 'wenxin',
  title: '文心雕龙',
  kind: 'source',
  subtitle: '刘勰十卷五十篇全本：从原道、文体到创作与批评，依原书篇次阅读',
  category: '中国古典文学',
  audience: '希望直接阅读刘勰《文心雕龙》五十篇原文，并把文体论、创作论与批评论放回全书结构中理解的读者。各篇保留赞曰，底本异文与版本提示另列。',
  preface: [
    '《文心雕龙》十卷五十篇，从《原道》至《序志》，兼及文章本原、文体流别、创作方法与批评实践。本馆依原书卷次逐篇收录，不把文学史中的概念说明或名句摘录当作原典全文。',
    '各篇正文与“赞曰”分列，传统字形和简体阅读层分别保存。底本中的异文、校记和来源页面自述的校对状态均另列；页面齐全不等于已经完成纸本校勘。',
    '《隐秀》传世文本存在阙叶、补文及疑似后人伪托问题。本馆保留底本所收文字，并在该篇明确标出范围与警示，不把补文静默删除，也不称其为无争议原文。',
  ],
  references: [
    { title: '文心雕龙（十卷五十篇）', author: '刘勰；中文维基文库数字整理', note: '本馆数字底本；逐篇固定修订见来源清单，古代正文公有领域，数字整理依 CC BY-SA 4.0' },
    { title: '文心雕龙（四库全书本）', author: '刘勰', note: '后续核对传本与缺文的参照，不与通行阅读层混拼字句' },
    { title: '文心雕龙注', author: '范文澜', note: '进一步研究篇旨、典故与文字校释的参考，不转载现代校注' },
  ],
  parts: [
    { title: '卷一', subtitle: '第 1—5 篇，共 5 篇', chapters: [
      { slug: 'wenxin-001', title: '原道' },
      { slug: 'wenxin-002', title: '征圣' },
      { slug: 'wenxin-003', title: '宗经' },
      { slug: 'wenxin-004', title: '正纬' },
      { slug: 'wenxin-005', title: '辨骚' },
    ]},
    { title: '卷二', subtitle: '第 6—10 篇，共 5 篇', chapters: [
      { slug: 'wenxin-006', title: '明诗' },
      { slug: 'wenxin-007', title: '乐府' },
      { slug: 'wenxin-008', title: '诠赋' },
      { slug: 'wenxin-009', title: '颂赞' },
      { slug: 'wenxin-010', title: '祝盟' },
    ]},
    { title: '卷三', subtitle: '第 11—15 篇，共 5 篇', chapters: [
      { slug: 'wenxin-011', title: '铭箴' },
      { slug: 'wenxin-012', title: '诔碑' },
      { slug: 'wenxin-013', title: '哀吊' },
      { slug: 'wenxin-014', title: '杂文' },
      { slug: 'wenxin-015', title: '谐讔' },
    ]},
    { title: '卷四', subtitle: '第 16—20 篇，共 5 篇', chapters: [
      { slug: 'wenxin-016', title: '史传' },
      { slug: 'wenxin-017', title: '诸子' },
      { slug: 'wenxin-018', title: '论说' },
      { slug: 'wenxin-019', title: '诏策' },
      { slug: 'wenxin-020', title: '檄移' },
    ]},
    { title: '卷五', subtitle: '第 21—25 篇，共 5 篇', chapters: [
      { slug: 'wenxin-021', title: '封禅' },
      { slug: 'wenxin-022', title: '章表' },
      { slug: 'wenxin-023', title: '奏启' },
      { slug: 'wenxin-024', title: '议对' },
      { slug: 'wenxin-025', title: '书记' },
    ]},
    { title: '卷六', subtitle: '第 26—30 篇，共 5 篇', chapters: [
      { slug: 'wenxin-026', title: '神思' },
      { slug: 'wenxin-027', title: '体性' },
      { slug: 'wenxin-028', title: '风骨' },
      { slug: 'wenxin-029', title: '通变' },
      { slug: 'wenxin-030', title: '定势' },
    ]},
    { title: '卷七', subtitle: '第 31—35 篇，共 5 篇', chapters: [
      { slug: 'wenxin-031', title: '情采' },
      { slug: 'wenxin-032', title: '镕裁' },
      { slug: 'wenxin-033', title: '声律' },
      { slug: 'wenxin-034', title: '章句' },
      { slug: 'wenxin-035', title: '丽辞' },
    ]},
    { title: '卷八', subtitle: '第 36—40 篇，共 5 篇', chapters: [
      { slug: 'wenxin-036', title: '比兴' },
      { slug: 'wenxin-037', title: '夸饰' },
      { slug: 'wenxin-038', title: '事类' },
      { slug: 'wenxin-039', title: '练字' },
      { slug: 'wenxin-040', title: '隐秀' },
    ]},
    { title: '卷九', subtitle: '第 41—45 篇，共 5 篇', chapters: [
      { slug: 'wenxin-041', title: '指瑕' },
      { slug: 'wenxin-042', title: '养气' },
      { slug: 'wenxin-043', title: '附会' },
      { slug: 'wenxin-044', title: '总术' },
      { slug: 'wenxin-045', title: '时序' },
    ]},
    { title: '卷十', subtitle: '第 46—50 篇，共 5 篇', chapters: [
      { slug: 'wenxin-046', title: '物色' },
      { slug: 'wenxin-047', title: '才略' },
      { slug: 'wenxin-048', title: '知音' },
      { slug: 'wenxin-049', title: '程器' },
      { slug: 'wenxin-050', title: '序志' },
    ]},
  ],
};
