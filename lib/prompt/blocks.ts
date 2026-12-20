import { BLANK_KEY_PATTERN, type BlankInput } from '@/lib/db/models/constants';
import type { BlankBlock, BlankBlockContent, Block, BlockContent, BlankMetaMap } from './types';

/**
 * blocks ↔ rawTemplate 的纯函数实现（PLAN §6.5）。
 *
 * 语法：`{{key}}` 表示空位；`\{{` 表示字面量 `{{`。
 * 文本块中的反斜杠与 `{{` 在渲染时会被转义，保证
 * `parse(render(blocks), { meta: extractMeta(blocks) })` 与规范 blocks 深相等。
 * 空位的 label/hint/input 等元数据不进入 rawTemplate，由 `meta` 参数按 key 合并。
 */

const OPEN = '{{';
const CLOSE = '}}';
const ESCAPED_OPEN = '\\{{';

export const DEFAULT_MAX_LENGTH: Record<BlankInput, number> = {
  short: 200,
  long: 4000,
  select: 200,
};

export function defaultBlankMeta(
  key: string,
): Required<Pick<BlankBlock, 'key' | 'label' | 'input' | 'required' | 'maxLength'>> {
  return {
    key,
    label: key,
    input: 'short',
    required: true,
    maxLength: DEFAULT_MAX_LENGTH.short,
  };
}

function escapeText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{\{/g, ESCAPED_OPEN);
}

export function blankContent(key: string, meta?: Partial<BlankMetaMap[string]>): BlankBlockContent {
  const base = defaultBlankMeta(key);
  const merged = { ...base, ...(meta ?? {}) };
  const input: BlankInput = merged.input ?? 'short';
  return {
    type: 'blank',
    key,
    label: merged.label ?? key,
    ...(merged.hint !== undefined ? { hint: merged.hint } : {}),
    input,
    ...(input === 'select' && merged.options !== undefined ? { options: merged.options } : {}),
    required: merged.required ?? true,
    maxLength: merged.maxLength ?? DEFAULT_MAX_LENGTH[input],
    ...(merged.defaultValue !== undefined ? { defaultValue: merged.defaultValue } : {}),
  };
}

/**
 * 解析 rawTemplate 为规范 blocks（内容层，不含 id）。
 * 相邻 text 合并、空 text 丢弃；未知 key 自动建 blank，label 默认等于 key。
 */
export function parse(raw: string, options: { meta?: BlankMetaMap } = {}): BlockContent[] {
  const meta = options.meta ?? {};
  const blocks: BlockContent[] = [];
  let buffer = '';
  let i = 0;

  const flush = () => {
    if (buffer.length > 0) {
      blocks.push({ type: 'text', text: buffer });
      buffer = '';
    }
  };

  while (i < raw.length) {
    const char = raw[i];

    if (char === '\\') {
      const next = raw[i + 1];
      if (next === '\\') {
        buffer += '\\';
        i += 2;
        continue;
      }
      if (next === '{' && raw[i + 2] === '{') {
        buffer += OPEN;
        i += 3;
        continue;
      }
      buffer += '\\';
      i += 1;
      continue;
    }

    if (char === '{' && raw[i + 1] === '{') {
      const close = raw.indexOf(CLOSE, i + 2);
      if (close !== -1) {
        const key = raw.slice(i + 2, close);
        if (BLANK_KEY_PATTERN.test(key)) {
          flush();
          blocks.push(blankContent(key, meta[key]));
          i = close + 2;
          continue;
        }
      }
      buffer += OPEN;
      i += 2;
      continue;
    }

    buffer += char;
    i += 1;
  }

  flush();
  return normalize(blocks);
}

/** 渲染规范 blocks 为 rawTemplate 文本镜像。 */
export function render(blocks: BlockContent[] | Block[]): string {
  return blocks
    .map((block) =>
      block.type === 'text' ? escapeText(block.text) : `${OPEN}${block.key}${CLOSE}`,
    )
    .join('');
}

/** 合并相邻 text、丢弃空 text、补齐 blank 默认元数据。 */
export function normalize(blocks: BlockContent[] | Block[]): BlockContent[] {
  const result: BlockContent[] = [];
  for (const block of blocks) {
    if (block.type === 'text') {
      const text = block.text ?? '';
      if (text.length === 0) continue;
      const last = result[result.length - 1];
      if (last && last.type === 'text') {
        last.text += text;
      } else {
        result.push({ type: 'text', text });
      }
      continue;
    }
    result.push(
      blankContent(block.key, {
        label: block.label,
        hint: block.hint,
        input: block.input,
        options: block.options,
        required: block.required,
        maxLength: block.maxLength,
        defaultValue: block.defaultValue,
      }),
    );
  }
  return result;
}

/** 提取 blank 元数据，供 rawTemplate 重解析时按 key 合并。 */
export function extractMeta(blocks: BlockContent[] | Block[]): BlankMetaMap {
  const meta: BlankMetaMap = {};
  for (const block of blocks) {
    if (block.type !== 'blank') continue;
    meta[block.key] = {
      label: block.label,
      ...(block.hint !== undefined ? { hint: block.hint } : {}),
      input: block.input,
      ...(block.options !== undefined ? { options: block.options } : {}),
      required: block.required,
      maxLength: block.maxLength,
      ...(block.defaultValue !== undefined ? { defaultValue: block.defaultValue } : {}),
    };
  }
  return meta;
}

export type IdFactory = () => string;

/** 内容层 → 存储层：为每个 block 分配稳定 id。 */
export function toBlocks(content: BlockContent[], newId: IdFactory): Block[] {
  return content.map((block) =>
    block.type === 'text'
      ? { id: newId(), type: 'text', text: block.text }
      : { id: newId(), ...block },
  );
}

/** 存储层 → 内容层：去掉 id，用于渲染与编译。 */
export function toContent(blocks: Block[] | BlockContent[]): BlockContent[] {
  return blocks.map((block) => {
    if (block.type === 'text') return { type: 'text', text: block.text };
    const { type: _type, id: _id, ...rest } = block as Block & { type: 'blank' };
    return { type: 'blank', ...rest } as BlockContent;
  });
}

export type BlockStats = {
  blocks: number;
  blanks: number;
  keys: string[];
};

export function blockStats(blocks: BlockContent[] | Block[]): BlockStats {
  let blanks = 0;
  const keys: string[] = [];
  for (const block of blocks) {
    if (block.type !== 'blank') continue;
    blanks += 1;
    if (!keys.includes(block.key)) keys.push(block.key);
  }
  return { blocks: blocks.length, blanks, keys };
}
