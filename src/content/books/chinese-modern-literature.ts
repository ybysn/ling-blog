import type { Book } from '@/lib/books';

/** 《中国现当代文学》：以文学制度、语言变革与作品形式为主线的读本。 */
export const chineseModernLiteratureBook: Book = {
  slug: 'chinese-modern-literature',
  title: '中国现当代文学',
  subtitle: '从文学革命到当代写作：小说、诗歌、散文与戏剧的百年流变',
  category: '中国现当代文学',
  audience:
    '适合已有基本文学阅读经验、希望把作家与作品放入历史脉络的读者。本书按文学语言和文体的变化组织，先读现代文学的发生，再按小说、诗歌、散文戏剧及当代转型展开。流派标签只用于帮助定位，具体作品仍需从叙述、意象和语言入手。',
  preface: [
    '中国现当代文学的变化，不只是旧题材换成新题材。白话文改变了写作的语言，报刊和出版改变了作品的传播，学校与社团改变了作者和读者的关系，新的媒介又不断重写小说、诗歌与戏剧的边界。',
    '本书把文学革命作为语言与制度的共同转向，继而讨论现代小说中的个人与社会、现代诗歌的形式探索、散文与话剧的公共空间，最后进入当代文学中的乡土、城市、历史记忆和叙事实验。同一作家可以跨越多个阶段，目录的位置只代表本章最集中的讨论。',
    '对作品的评价尽量落实到文本：叙述者站在哪里，时间怎样组织，意象如何复现，方言和书面语承担什么功能。时代背景帮助解释作品为何如此写成，却不能代替作品本身。',
  ],
  references: [
    { title: '中国现代文学三十年（修订本）', author: '钱理群、温儒敏、吴福辉', note: '现代文学思潮、作家与文体的基本参照' },
    { title: '中国当代文学史', author: '洪子诚', note: '当代文学制度、流派与创作转型' },
    { title: '中国现代小说史', author: '夏志清', note: '现代小说作品的另一种批评视角' },
    { title: '中国现代文学史', author: '程光炜 等', note: '文学史脉络与作品阐释的教学参考' },
    { title: '中国新文学大系', author: '赵家璧 主编', note: '现代文学原始作品与文学史资料' },
  ],
  parts: [
    {
      title: '第一部分 现代文学的发生',
      subtitle: '白话、个人与新的文学共同体',
      chapters: [
        { slug: 'hu-shi-literary-revolution', title: '胡适与文学革命' },
        { slug: 'lu-xun-nahan', title: '鲁迅《呐喊》与现代小说的开端' },
        { slug: 'yu-dafu-chenlun', title: '郁达夫《沉沦》与自叙传小说' },
        { slug: 'guo-moruo-nvshen', title: '郭沫若《女神》与浪漫主义' },
        { slug: 'xu-zhimo-xinyue', title: '徐志摩与新月派' },
        { slug: 'ding-ling-shafei', title: '丁玲《莎菲女士的日记》' },
      ],
    },
    {
      title: '第二部分 现代小说的多种路径',
      subtitle: '社会剖析、日常经验、地域书写与心理探索',
      chapters: [
        { slug: 'mao-dun-ziye', title: '茅盾《子夜》与社会剖析小说' },
        { slug: 'ba-jin-jia', title: '巴金《家》与家族叙事' },
        { slug: 'lao-she-luotuo-xiangzi', title: '老舍《骆驼祥子》与京味小说' },
        { slug: 'shen-congwen-biancheng', title: '沈从文《边城》与湘西书写' },
        { slug: 'zhang-ailing', title: '张爱玲的都市与苍凉美学' },
        { slug: 'qian-zhongshu-weicheng', title: '钱钟书《围城》的反讽叙事' },
        { slug: 'zhao-shuli-shan-yao', title: '赵树理与解放区文学' },
        { slug: 'sun-li-baiyangdian', title: '孙犁与荷花淀派' },
        { slug: 'xiao-hong-hulanhe', title: '萧红《呼兰河传》与生命书写' },
        { slug: 'fei-ming-jingpai', title: '废名与京派小说' },
        { slug: 'shi-zhecun-xinganjue', title: '施蛰存与新感觉派' },
        { slug: 'sha-ting-sanji', title: '沙汀、艾芜与乡土小说' },
        { slug: 'zhang-henshui-yanghu', title: '张恨水与鸳鸯蝴蝶派' },
      ],
    },
    {
      title: '第三部分 现代诗歌的变形',
      subtitle: '从白话新诗到九叶诗派的语言实验',
      chapters: [
        { slug: 'ai-qing-shi', title: '艾青：土地与太阳的诗人' },
        { slug: 'dai-wangshu-xiandai-pai', title: '戴望舒与现代派诗' },
        { slug: 'bian-zhilin-shi', title: '卞之琳与主智的诗' },
        { slug: 'mu-dan-jiuye', title: '穆旦与九叶诗派' },
      ],
    },
    {
      title: '第四部分 散文与戏剧',
      subtitle: '言志、杂文、人生趣味与现代剧场',
      chapters: [
        { slug: 'lu-xun-yecao', title: '鲁迅《野草》与杂文' },
        { slug: 'zhou-zuoren-santi', title: '周作人与言志派散文' },
        { slug: 'lin-yutang-rensheng', title: '林语堂与生活艺术' },
        { slug: 'cao-yu-leiyu', title: '曹禺《雷雨》与现代话剧' },
      ],
    },
    {
      title: '第五部分 当代文学的展开',
      subtitle: '历史经验、城乡叙事与诗歌的重新出发',
      chapters: [
        { slug: 'a-cheng-qiwang', title: '阿城《棋王》与寻根文学' },
        { slug: 'wang-zengqi', title: '汪曾祺的抒情与人情' },
        { slug: 'menglong-poetry', title: '朦胧诗与一代人的表达' },
        { slug: 'hai-zi-shiren', title: '海子：麦地与远方的抒情' },
        { slug: 'shi-zhi-poetry-1980s', title: '八十年代诗歌：从朦胧诗到第三代' },
        { slug: 'xi-chuan-yu-jian', title: '西川、于坚与口语诗' },
        { slug: 'wang-shuo-wanzhu', title: '王朔与顽主文学' },
        { slug: 'mo-yan-honggaoliang', title: '莫言与《红高粱家族》' },
        { slug: 'yu-hua-xianfeng', title: '余华与先锋小说' },
        { slug: 'ge-fei-xushi', title: '格非与叙事迷宫' },
        { slug: 'su-tong-huangque', title: '苏童与《妻妾成群》' },
        { slug: 'chen-zhongshi-baolu', title: '陈忠实与《白鹿原》' },
        { slug: 'jia-pingwao-feidu', title: '贾平凹与《废都》' },
        { slug: 'liu-cixin-santi', title: '刘慈欣《三体》与中国科幻' },
        { slug: 'shi-tie-sheng-womenditan', title: '史铁生《我与地坛》' },
      ],
    },
  ],
};
