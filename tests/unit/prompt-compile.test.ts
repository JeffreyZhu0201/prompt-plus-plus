import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MAX_LENGTH,
  blankContent,
  extractMeta,
  parse,
  render,
  toBlocks,
} from '@/lib/prompt/blocks';
import { compile } from '@/lib/prompt/compile';

let idCounter = 0;
const newId = () => `b${(idCounter += 1)}`;

const roundtripFixtures: Array<[string, string]> = [
  ['纯中文文本', '请把下面这段话改写成更简洁的版本。'],
  ['单个空位', '{{topic}}'],
  ['文本 + 空位 + 文本', '请写一篇关于 {{topic}} 的文章，面向 {{audience}}。'],
  ['转义的字面量 {{', '用 \\{\\{ 表示空位开始，而不是插值。'],
  ['转义的反斜杠', '路径 C:\\\\temp 与 \\\\n 都按原文保留。'],
  ['重复 key', '{{name}} 你好，再次确认：{{name}}。'],
  ['未知 key 自动建空位', '总结 {{unknown_key}} 的要点。'],
  ['非法 key 保持字面量', '花括号 {{123}} 与 {{}} 不是空位。'],
  ['emoji 文本', '🎯 目标：把 🚀 发射流程写成清单 ✅。'],
  ['CRLF 换行', '第一行\r\n第二行\r\n第三行'],
  ['空字符串', ''],
  ['只有空白', '   \n\t  '],
  ['未闭合的 {{', '这行有 {{ 但没有闭合。'],
  ['相邻空位', '{{a1}}{{b2}}'],
  ['首尾空位', '{{start}}中间{{end}}'],
  ['多个连续空格', '保留    这些    空格'],
  ['全角标点与括号', '（一）「引用」；《书名》——破折号。'],
  ['大小写与下划线 key', '{{UserName}} / {{user_name}} / {{user-name}}'],
  ['长文本', '长'.repeat(5_000)],
  ['单反斜杠后跟普通字符', '不是转义：\\n 与 \\t 保留。'],
];

describe('parse / render 往返（PLAN §6.5）', () => {
  it.each(roundtripFixtures)('%s：parse(render(x)) 深相等', (_name, raw) => {
    const first = parse(raw);
    const second = parse(render(first));
    expect(second).toEqual(first);
  });

  it('渲染后再解析保持 blocks 顺序与重复 key', () => {
    const blocks = parse('A {{name}} B {{name}} C');
    expect(blocks.filter((block) => block.type === 'blank')).toHaveLength(2);
    expect(render(blocks)).toBe('A {{name}} B {{name}} C');
  });

  it('非法 key 不会生成空位', () => {
    const blocks = parse('{{1bad}} {{a}}');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual({ type: 'text', text: '{{1bad}} {{a}}' });
  });

  it('相邻文本合并、空文本丢弃', () => {
    const blocks = parse('前\\{{后}}');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual({ type: 'text', text: '前{{后}}' });
  });

  it('元数据通过 meta 往返（rawTemplate 只承载 key）', () => {
    const rich = [
      blankContent('topic', {
        label: '主题',
        hint: '一句话说明',
        input: 'long',
        required: false,
        maxLength: 1200,
        defaultValue: '默认主题',
      }),
      blankContent('style', {
        label: '风格',
        input: 'select',
        options: ['正式', '轻松'],
        required: true,
      }),
    ];
    const raw = render(rich);
    const reparsed = parse(raw, { meta: extractMeta(rich) });
    expect(reparsed).toEqual(rich);
    expect(toBlocks(reparsed, newId).every((block) => Boolean(block.id))).toBe(true);
  });

  it('默认元数据：short/required/200', () => {
    expect(parse('{{topic}}')[0]).toEqual(
      blankContent('topic', {
        label: 'topic',
        input: 'short',
        required: true,
        maxLength: DEFAULT_MAX_LENGTH.short,
      }),
    );
  });
});

describe('compile（PLAN §6.5 / §5.3）', () => {
  const blocks = parse('你好 {{name}}，欢迎来到 {{city}}。{{name}}');

  it('替换空位并保留重复 key 的值', () => {
    const result = compile(blocks, { name: '小林', city: '上海' });
    expect(result.compiledText).toBe('你好 小林，欢迎来到 上海。小林');
    expect(result.missing).toEqual([]);
    expect(result.charCount).toBe(Array.from(result.compiledText).length);
  });

  it('2026-12-22：required 仅为兼容字段，无值不再记入 missing（去重为空），输出空串', () => {
    const result = compile(blocks, { city: '上海' });
    expect(result.missing).toEqual([]);
    expect(result.compiledText).toBe('你好 ，欢迎来到 上海。');
  });

  it('可选空位无值 → 不算 missing，输出空串', () => {
    const optional = parse('前 {{note}} 后', {
      meta: { note: { required: false, label: '备注' } },
    });
    const result = compile(optional, {});
    expect(result.missing).toEqual([]);
    expect(result.compiledText).toBe('前  后');
  });

  it('defaultValue 兜底', () => {
    const withDefault = parse('{{tone}}', {
      meta: { tone: { defaultValue: '中性', label: '语气' } },
    });
    expect(compile(withDefault, {}).compiledText).toBe('中性');
    expect(compile(withDefault, { tone: '活泼' }).compiledText).toBe('活泼');
  });

  it('未知 key 产生 UNKNOWN_KEY 警告，空值不计', () => {
    const result = compile(parse('{{known}}'), {
      known: 'x',
      extra: 'y',
      empty: '',
    });
    expect(result.warnings).toEqual([{ code: 'UNKNOWN_KEY', key: 'extra' }]);
  });

  it('只 trim 首尾，不重排内部空白', () => {
    const result = compile(parse('  第一行\n\n第二行  '), {});
    expect(result.compiledText).toBe('第一行\n\n第二行');
  });

  it('charCount 按码位计算（emoji 记 1）', () => {
    const result = compile(parse('🎯🚀✅'), {});
    expect(result.charCount).toBe(3);
  });

  it('空模板编译为空串', () => {
    expect(compile([], {})).toEqual({
      compiledText: '',
      missing: [],
      charCount: 0,
      warnings: [],
    });
  });
});
