import type { Book } from '@/lib/books';

/** 《楚辞》原典：依刘向辑本、王逸十七卷体系，组诗拆为独立篇目逐篇阅读。 */
export const chuciBook: Book = {
  slug: 'chuci',
  title: '楚辞',
  kind: 'source',
  subtitle: '十七卷全本：离骚、九歌、天问、九章等 65 篇作品原文，依原书卷次逐篇阅读',
  category: '中国古典文学',
  audience: '希望直接阅读《楚辞》作品原文，而不是只读屈原生平或文学史概论的读者。组诗《九歌》《九章》《七谏》《九怀》《九叹》《九思》拆为独立篇目；异文与底本另列，不把王逸序与注疏混入正文。',
  preface: [
    '《楚辞》由西汉刘向辑录，东汉王逸作《楚辞章句》时增为十七卷。本馆按十七卷体系收录作品原文，从《离骚》到《九思》，逐篇成页，而不是在一篇概论里摘引几句。',
    '《九歌》《九章》《七谏》《九怀》《九叹》《九思》等组诗拆为独立篇目，保留原书卷次与篇次。每页先列作品原文，再列底本标出的异文和来源修订；默认以简体呈现，同时保存传统汉字底本。',
    '底本为中文维基文库逐篇文本。其中《七谏》原页面篇题与正文错位，本馆依王逸《楚辞章句》卷十三与《东方大中集》的篇题归属重排，并在校记中说明；《离骚》底本标注存疑的两句仍依底本保留，校记另注。',
  ],
  references: [
    { title: '楚辞（十七卷逐篇文本与目录）', author: '中文维基文库', note: '本馆数字底本；逐篇保留固定修订地址，正文公有领域，数字录入整理依 CC BY-SA 4.0' },
    { title: '楚辞章句', author: '王逸', note: '篇目归属与《七谏》分篇的核对依据；注疏不混入本馆白文正文' },
    { title: '楚辞补注', author: '洪兴祖', note: '进一步阅读文字校释与异文的参考书，不转载现代整理本' },
    { title: '楚辞集注', author: '朱熹', note: '理解作品义理与篇章结构的参照' },
  ],
  parts: [
    { title: '卷一 · 离骚', subtitle: '屈原作品，1 篇', chapters: [
      { slug: 'chuci-001', title: '离骚' },
    ]},
    { title: '卷二 · 九歌', subtitle: '屈原（传统归属），《九歌》十一篇，11 篇', chapters: [
      { slug: 'chuci-002', title: '东皇太一' },
      { slug: 'chuci-003', title: '云中君' },
      { slug: 'chuci-004', title: '大司命' },
      { slug: 'chuci-005', title: '少司命' },
      { slug: 'chuci-006', title: '东君' },
      { slug: 'chuci-007', title: '湘君' },
      { slug: 'chuci-008', title: '湘夫人' },
      { slug: 'chuci-009', title: '河伯' },
      { slug: 'chuci-010', title: '山鬼' },
      { slug: 'chuci-011', title: '国殇' },
      { slug: 'chuci-012', title: '礼魂' },
    ]},
    { title: '卷三 · 天问', subtitle: '屈原作品，1 篇', chapters: [
      { slug: 'chuci-013', title: '天问' },
    ]},
    { title: '卷四 · 九章', subtitle: '屈原，《九章》九篇，9 篇', chapters: [
      { slug: 'chuci-014', title: '九章·惜诵' },
      { slug: 'chuci-015', title: '九章·涉江' },
      { slug: 'chuci-016', title: '九章·哀郢' },
      { slug: 'chuci-017', title: '九章·抽思' },
      { slug: 'chuci-018', title: '九章·怀沙' },
      { slug: 'chuci-019', title: '九章·思美人' },
      { slug: 'chuci-020', title: '九章·惜往日' },
      { slug: 'chuci-021', title: '九章·橘颂' },
      { slug: 'chuci-022', title: '九章·悲回风' },
    ]},
    { title: '卷五 · 远游', subtitle: '屈原作品，1 篇', chapters: [
      { slug: 'chuci-023', title: '远游' },
    ]},
    { title: '卷六 · 卜居', subtitle: '屈原作品，1 篇', chapters: [
      { slug: 'chuci-024', title: '卜居' },
    ]},
    { title: '卷七 · 渔父', subtitle: '屈原作品，1 篇', chapters: [
      { slug: 'chuci-025', title: '渔父' },
    ]},
    { title: '卷八 · 九辩', subtitle: '宋玉作品，1 篇', chapters: [
      { slug: 'chuci-026', title: '九辩' },
    ]},
    { title: '卷九 · 招魂', subtitle: '宋玉作品，1 篇', chapters: [
      { slug: 'chuci-027', title: '招魂' },
    ]},
    { title: '卷十 · 大招', subtitle: '屈原作品，1 篇', chapters: [
      { slug: 'chuci-028', title: '大招' },
    ]},
    { title: '卷十一 · 惜誓', subtitle: '贾谊作品，1 篇', chapters: [
      { slug: 'chuci-029', title: '惜誓' },
    ]},
    { title: '卷十二 · 招隐士', subtitle: '淮南小山作品，1 篇', chapters: [
      { slug: 'chuci-030', title: '招隐士' },
    ]},
    { title: '卷十三 · 七谏', subtitle: '东方朔，《七谏》七篇（依《楚辞章句》归位），7 篇', chapters: [
      { slug: 'chuci-031', title: '七谏·初放' },
      { slug: 'chuci-032', title: '七谏·沉江' },
      { slug: 'chuci-033', title: '七谏·怨世' },
      { slug: 'chuci-034', title: '七谏·怨思' },
      { slug: 'chuci-035', title: '七谏·自悲' },
      { slug: 'chuci-036', title: '七谏·哀命' },
      { slug: 'chuci-037', title: '七谏·谬谏' },
    ]},
    { title: '卷十四 · 哀时命', subtitle: '庄忌作品，1 篇', chapters: [
      { slug: 'chuci-038', title: '哀时命' },
    ]},
    { title: '卷十五 · 九怀', subtitle: '王褒，《九怀》九篇，9 篇', chapters: [
      { slug: 'chuci-039', title: '九怀·匡机' },
      { slug: 'chuci-040', title: '九怀·通路' },
      { slug: 'chuci-041', title: '九怀·危俊' },
      { slug: 'chuci-042', title: '九怀·昭世' },
      { slug: 'chuci-043', title: '九怀·尊嘉' },
      { slug: 'chuci-044', title: '九怀·蓄英' },
      { slug: 'chuci-045', title: '九怀·思忠' },
      { slug: 'chuci-046', title: '九怀·陶壅' },
      { slug: 'chuci-047', title: '九怀·株昭' },
    ]},
    { title: '卷十六 · 九叹', subtitle: '刘向，《九叹》九篇，9 篇', chapters: [
      { slug: 'chuci-048', title: '九叹·逢纷' },
      { slug: 'chuci-049', title: '九叹·离世' },
      { slug: 'chuci-050', title: '九叹·怨思' },
      { slug: 'chuci-051', title: '九叹·远逝' },
      { slug: 'chuci-052', title: '九叹·惜贤' },
      { slug: 'chuci-053', title: '九叹·忧苦' },
      { slug: 'chuci-054', title: '九叹·愍命' },
      { slug: 'chuci-055', title: '九叹·思古' },
      { slug: 'chuci-056', title: '九叹·远游' },
    ]},
    { title: '卷十七 · 九思', subtitle: '王逸，《九思》九篇，9 篇', chapters: [
      { slug: 'chuci-057', title: '九思·逢尤' },
      { slug: 'chuci-058', title: '九思·怨上' },
      { slug: 'chuci-059', title: '九思·疾世' },
      { slug: 'chuci-060', title: '九思·悯上' },
      { slug: 'chuci-061', title: '九思·遭厄' },
      { slug: 'chuci-062', title: '九思·悼乱' },
      { slug: 'chuci-063', title: '九思·伤时' },
      { slug: 'chuci-064', title: '九思·哀岁' },
      { slug: 'chuci-065', title: '九思·守志' },
    ]},
  ],
};
