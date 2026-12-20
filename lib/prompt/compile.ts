import { charCount } from './types';
import type { Block, BlockContent } from './types';

/**
 * 编译（PLAN §6.5 / §5.3）：
 * - text 原样输出，blank 输出 values[key]（缺省值兜底，可选为空则空串）；
 * - 必填且无值 → 记入 missing[]；
 * - values 中出现模板没有的 key → UNKNOWN_KEY 警告；
 * - 输出仅 trim 首尾，不重排空白；
 * - 字符数按码位（Array.from）。
 */

export type CompileWarning = { code: 'UNKNOWN_KEY'; key: string };

export type CompileResult = {
  compiledText: string;
  missing: string[];
  charCount: number;
  warnings: CompileWarning[];
};

export type PromptValues = Record<string, string | undefined>;

export function compile(
  blocks: BlockContent[] | Block[],
  values: PromptValues = {},
): CompileResult {
  const blankKeys = new Set<string>();
  const parts: string[] = [];
  const missing: string[] = [];

  for (const block of blocks) {
    if (block.type === 'text') {
      parts.push(block.text);
      continue;
    }

    blankKeys.add(block.key);
    const value = values[block.key];
    const filled = value !== undefined && value !== null && value !== '';
    if (filled) {
      parts.push(String(value));
      continue;
    }
    if (block.defaultValue !== undefined) {
      parts.push(String(block.defaultValue));
      continue;
    }
    if (block.required) missing.push(block.key);
    parts.push('');
  }

  const compiledText = parts.join('').trim();
  const warnings: CompileWarning[] = [];
  for (const key of Object.keys(values)) {
    const value = values[key];
    if (value === undefined || value === '') continue;
    if (!blankKeys.has(key)) warnings.push({ code: 'UNKNOWN_KEY', key });
  }

  return {
    compiledText,
    missing: Array.from(new Set(missing)),
    charCount: charCount(compiledText),
    warnings,
  };
}
