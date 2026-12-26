import { describe, expect, it } from 'vitest';

import { DEFAULT_MAX_LENGTH } from '@/lib/prompt/blocks';
import {
  createInsertBlock,
  insertBlockAt,
  nextBlankIdentity,
  removeBlockById,
  resolveInsertIndex,
} from '@/lib/workbench/block-ops';
import type { PromptBlock } from '@/lib/workbench/types';

const blocks: PromptBlock[] = [
  { id: 't1', type: 'text', text: '开头 ' },
  { id: 'b1', type: 'blank', key: 'product', label: '产品', input: 'short', required: false },
  { id: 'b2', type: 'blank', key: 'blank1', label: '已有空位', input: 'long', required: false },
  { id: 't2', type: 'text', text: ' 结尾' },
];

describe('block-ops（第 3 列公共 block 插入/删除）', () => {
  it('nextBlankIdentity 避开已有空位 key 并生成可读名称', () => {
    expect(nextBlankIdentity(blocks)).toEqual({ key: 'blank2', label: '新空位 2' });
    expect(nextBlankIdentity([])).toEqual({ key: 'blank1', label: '新空位 1' });
  });

  it('createInsertBlock 生成空文字块或默认 short 空位（required false）', () => {
    expect(createInsertBlock('text', 'n1', blocks)).toEqual({ id: 'n1', type: 'text', text: '' });
    expect(createInsertBlock('blank', 'n2', blocks)).toEqual({
      id: 'n2',
      type: 'blank',
      key: 'blank2',
      label: '新空位 2',
      input: 'short',
      required: false,
      maxLength: DEFAULT_MAX_LENGTH.short,
    });
  });

  it('resolveInsertIndex 按 prevId / nextId 定位到块边界', () => {
    expect(resolveInsertIndex(blocks, { prevId: 't1', nextId: 'b1' })).toBe(1);
    expect(resolveInsertIndex(blocks, { prevId: 'b1', nextId: 'b2' })).toBe(2);
    expect(resolveInsertIndex(blocks, { prevId: 't2', nextId: null })).toBe(4);
    expect(resolveInsertIndex(blocks, { prevId: null, nextId: 't1' })).toBe(0);
    expect(resolveInsertIndex([], { prevId: null, nextId: null })).toBe(0);
  });

  it('resolveInsertIndex 在 anchor 失效时回退到邻近边界', () => {
    // prevId 失效时改用 nextId；nextId 失效时落到末尾
    expect(resolveInsertIndex(blocks, { prevId: 'gone', nextId: 'b2' })).toBe(2);
    expect(resolveInsertIndex(blocks, { prevId: 'gone', nextId: null })).toBe(4);
    expect(resolveInsertIndex(blocks, { prevId: null, nextId: 'gone' })).toBe(0);
    expect(resolveInsertIndex(blocks, { prevId: 'gone', nextId: 'also-gone' })).toBe(4);
  });

  it('insertBlockAt 不修改原数组并夹紧越界索引', () => {
    const created = createInsertBlock('text', 'n1', blocks);
    const inserted = insertBlockAt(blocks, 2, created);
    expect(inserted.map((block) => block.id)).toEqual(['t1', 'b1', 'n1', 'b2', 't2']);
    expect(blocks).toHaveLength(4);
    expect(insertBlockAt(blocks, -5, created)[0].id).toBe('n1');
    expect(insertBlockAt(blocks, 99, created).at(-1)?.id).toBe('n1');
  });

  it('removeBlockById 只移除目标块且不修改原数组', () => {
    const next = removeBlockById(blocks, 'b1');
    expect(next.map((block) => block.id)).toEqual(['t1', 'b2', 't2']);
    expect(blocks).toHaveLength(4);
    expect(removeBlockById(blocks, 'missing')).toEqual(blocks);
  });
});
