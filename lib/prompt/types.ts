import type { BlankInput } from '@/lib/db/models/constants';

/**
 * Prompt 的规范化数据结构（PLAN §4.3.5 / §6.5）。
 *
 * `BlockContent` 是「内容层」：不含 id，可被 rawTemplate 完整往返；
 * `Block` 是「存储层」：内容 + 稳定 id（nanoid(12)），供编辑器与 API 使用。
 */

export interface TextBlockContent {
  type: 'text';
  /** 原文；保留换行、空格与 CRLF。 */
  text: string;
}

export interface BlankBlockContent {
  type: 'blank';
  /** `^[a-zA-Z][a-zA-Z0-9_-]{1,23}$`，模板内可重复引用。 */
  key: string;
  /** 显示名；从 rawTemplate 解析且未提供元数据时默认等于 key。 */
  label: string;
  hint?: string;
  input: BlankInput;
  /** input=select 时的选项，≤20 项。 */
  options?: string[];
  required: boolean;
  /** short 默认 200，long 默认 4000。 */
  maxLength: number;
  defaultValue?: string;
}

export type BlockContent = TextBlockContent | BlankBlockContent;

export type TextBlock = TextBlockContent & { id: string };
export type BlankBlock = BlankBlockContent & { id: string };
export type Block = TextBlock | BlankBlock;

/** blank 的元数据（可由编辑器单独维护，往返时按 key 合并）。 */
export type BlankMeta = Omit<BlankBlockContent, 'type' | 'key'>;

export type BlankMetaMap = Record<string, Partial<BlankMeta>>;

export function isTextBlock(block: BlockContent): block is TextBlockContent {
  return block.type === 'text';
}

export function isBlankBlock(block: BlockContent): block is BlankBlockContent {
  return block.type === 'blank';
}

/** 按码位计数，兼容 emoji（PLAN §6.5）。 */
export function charCount(text: string): number {
  return Array.from(text).length;
}
