import { DEFAULT_MAX_LENGTH } from '@/lib/prompt/blocks';
import type { PromptBlock } from '@/lib/workbench/types';

/**
 * 第 3 列「block」结构操作纯函数（2026-12-26）：
 * 固定文字块与空位块共享同一插入/删除入口；空位 key 自动避让已有 key，
 * 满足 `^[a-zA-Z][a-zA-Z0-9_-]{1,23}$` 与 schema 的 default 约束。
 */

export type InsertBlockKind = 'text' | 'blank';

export type InsertAnchor = {
  /** 插在哪个块之后；null 表示位于最前。 */
  prevId: string | null;
  /** 插在哪个块之前；null 表示位于最后。 */
  nextId: string | null;
};

export function nextBlankIdentity(blocks: PromptBlock[]): { key: string; label: string } {
  const used = new Set(blocks.flatMap((block) => (block.type === 'blank' ? [block.key] : [])));
  for (let n = 1; n <= 999; n += 1) {
    const key = `blank${n}`;
    if (!used.has(key)) return { key, label: `新空位 ${n}` };
  }
  const suffix = Date.now().toString(36).slice(-4);
  return { key: `blank_${suffix}`.slice(0, 24), label: '新空位' };
}

export function createInsertBlock(
  kind: InsertBlockKind,
  id: string,
  existing: PromptBlock[],
): PromptBlock {
  if (kind === 'text') return { id, type: 'text', text: '' };
  const { key, label } = nextBlankIdentity(existing);
  return {
    id,
    type: 'blank',
    key,
    label,
    input: 'short',
    required: false,
    maxLength: DEFAULT_MAX_LENGTH.short,
  };
}

export function resolveInsertIndex(blocks: PromptBlock[], anchor: InsertAnchor): number {
  if (blocks.length === 0) return 0;
  if (anchor.prevId) {
    const prevIndex = blocks.findIndex((block) => block.id === anchor.prevId);
    if (prevIndex >= 0) return prevIndex + 1;
  }
  if (anchor.nextId) {
    const nextIndex = blocks.findIndex((block) => block.id === anchor.nextId);
    if (nextIndex >= 0) return nextIndex;
  }
  if (anchor.prevId && !anchor.nextId) return blocks.length;
  if (!anchor.prevId && anchor.nextId) return 0;
  return blocks.length;
}

export function insertBlockAt(
  blocks: PromptBlock[],
  index: number,
  block: PromptBlock,
): PromptBlock[] {
  const at = Math.max(0, Math.min(blocks.length, Math.trunc(index)));
  return [...blocks.slice(0, at), block, ...blocks.slice(at)];
}

export function removeBlockById(blocks: PromptBlock[], blockId: string): PromptBlock[] {
  return blocks.filter((block) => block.id !== blockId);
}
