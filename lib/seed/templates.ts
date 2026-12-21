import type { BlankMetaMap } from '../prompt/types';

/**
 * 6 条内置示例模板（PLAN M4 清单）：周报、商品文案、邮件润色、会议纪要、面试题、小红书文案。
 * 空位 key 使用英文，label 通过 meta 提供中文显示名。
 * 同时被 `scripts/db-seed.ts` 与注册流程（复制到新用户自己的 workspace）使用，保持租户隔离。
 */
export type SeedTemplate = {
  title: string;
  description: string;
  category: string;
  tags: string[];
  raw: string;
  meta: BlankMetaMap;
};

export const SEED_TEMPLATES: SeedTemplate[] = [
  {
    title: '周报生成',
    description: '把本周零散进展整理成一份克制、可读的团队周报。',
    category: '工作',
    tags: ['周报', '写作'],
    raw: `你是资深的团队管理者与写作顾问。请根据下面的信息，为 {{product}} 撰写一份面向 {{audience}} 的周报。

语气：克制、具体、不堆砌形容词。
结构：本周进展、风险与需要支持、下周计划，每部分不超过三点。
补充素材：{{notes}}

输出格式：Markdown 列表；先结论后细节；不编造未提供的数据。`,
    meta: {
      product: { label: '团队或项目名称', input: 'short', required: true },
      audience: {
        label: '目标读者',
        input: 'short',
        required: true,
        hint: '如：直属上级、全体成员',
      },
      notes: {
        label: '补充素材',
        input: 'long',
        required: false,
        hint: '粘贴会议速记或关键数字',
      },
    },
  },
  {
    title: '商品文案',
    description: '面向目标人群的产品介绍，先给结论，再给理由。',
    category: '我的模板',
    tags: ['文案', '商品'],
    raw: `你是一名产品文案编辑。为 {{product}} 写一段 {{length}} 字以内的介绍，面向 {{audience}}。

要求：
1. 第一句话给出最具体的利益点，不写空泛形容词；
2. 用 {{tone}} 的语气；
3. 结尾给一个明确的行动建议；
4. 不编造参数与销量。

输出为纯文本，不使用 Markdown 标题。`,
    meta: {
      product: { label: '产品名称', input: 'short', required: true },
      length: { label: '字数上限', input: 'short', required: true, defaultValue: '120' },
      audience: { label: '目标人群', input: 'short', required: true },
      tone: {
        label: '语气',
        input: 'select',
        required: true,
        options: ['克制', '热情', '专业', '轻松'],
      },
    },
  },
  {
    title: '邮件润色',
    description: '保留原意的同时，让邮件更清晰、更有分寸。',
    category: '写作',
    tags: ['邮件', '润色'],
    raw: `你是商务沟通顾问。请润色下面这封邮件，收件人是 {{recipient}}，沟通目标是 {{goal}}。

原文：
{{draft}}

要求：
- 保留全部事实与承诺，不新增信息；
- 语气 {{tone}}，删除重复与客套；
- 先结论后背景，段落不超过三句；
- 输出润色后的正文，并在末尾用一行列出你做的关键改动。`,
    meta: {
      recipient: { label: '收件人', input: 'short', required: true },
      goal: { label: '沟通目标', input: 'short', required: true },
      draft: { label: '邮件原文', input: 'long', required: true },
      tone: {
        label: '语气',
        input: 'select',
        required: true,
        options: ['正式', '中性', '友好'],
        defaultValue: '中性',
      },
    },
  },
  {
    title: '会议纪要',
    description: '把讨论整理成可执行的结论、负责人和时间点。',
    category: '工作',
    tags: ['会议', '纪要'],
    raw: `你是会议记录员。根据以下速记整理 {{meeting}} 的会议纪要。

速记：
{{notes}}

输出结构：
1. 一句话结论；
2. 决议清单（每条含负责人与时间点；未确定的标注「待定」）；
3. 风险与依赖；
4. 下次会议前需要完成的动作。

要求：只使用速记中出现的信息；不确定的内容标注「待确认」，不要猜测。`,
    meta: {
      meeting: { label: '会议名称', input: 'short', required: true },
      notes: { label: '会议速记', input: 'long', required: true },
    },
  },
  {
    title: '面试题',
    description: '围绕岗位能力生成由浅入深的结构化面试题。',
    category: '工作',
    tags: ['面试', '招聘'],
    raw: `你是 {{role}} 岗位的面试官。请为 {{level}} 候选人设计 {{count}} 道面试题。

要求：
- 覆盖 {{focus}}；
- 由浅入深，每道题说明考察点与合格回答的关键要素；
- 至少包含一道真实场景题；
- 不使用与岗位无关的脑筋急转弯。

输出为编号列表，语言简洁。`,
    meta: {
      role: { label: '岗位', input: 'short', required: true },
      level: {
        label: '候选人级别',
        input: 'select',
        required: true,
        options: ['初级', '中级', '高级'],
        defaultValue: '中级',
      },
      count: { label: '题目数量', input: 'short', required: true, defaultValue: '5' },
      focus: { label: '考察重点', input: 'long', required: true },
    },
  },
  {
    title: '小红书文案',
    description: '口语化、有场景感的种草笔记，避免夸张与虚假承诺。',
    category: '写作',
    tags: ['小红书', '种草'],
    raw: `你是生活方式内容编辑。为 {{product}} 写一篇小红书笔记，目标读者是 {{audience}}。

要求：
- 开头用一个具体生活场景切入，不标题党；
- 正文 3–5 段，口语化，真实体验口吻；
- 列出 3 个使用场景与 1 个不适合的场景；
- 不虚构功效、不写绝对化用语；
- 结尾给 3–5 个相关话题标签。`,
    meta: {
      product: { label: '产品名称', input: 'short', required: true },
      audience: { label: '目标读者', input: 'short', required: true },
    },
  },
];
