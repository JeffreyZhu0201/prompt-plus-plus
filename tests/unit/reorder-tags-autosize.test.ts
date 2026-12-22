import { describe, expect, it } from 'vitest';

import { estimateAutoSize } from '@/lib/workbench/autosize';
import {
  applyCategoryOrderToTree,
  applyPromptOrder,
  applyPromptOrderToInfinite,
  computeDropOrder,
  computeMoveOrder,
  moveItem,
} from '@/lib/workbench/reorder';
import { addTagsFromText, splitTagText } from '@/lib/workbench/tags';
import type { CategoryNode, PromptSummary } from '@/lib/workbench/types';

function category(id: string, sortOrder: number, children: CategoryNode[] = []): CategoryNode {
  return {
    id,
    parentId: null,
    name: id,
    path: id,
    depth: 0,
    sortOrder,
    templateCount: 0,
    children,
  };
}

describe('拖拽/键盘排序纯函数', () => {
  it('moveItem 与 computeDropOrder 计算 before/after，无变化返回 null', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(computeDropOrder(['a', 'b', 'c'], 'a', 'c', 'after')).toEqual(['b', 'c', 'a']);
    expect(computeDropOrder(['a', 'b', 'c'], 'c', 'a', 'before')).toEqual(['c', 'a', 'b']);
    expect(computeDropOrder(['a', 'b', 'c'], 'a', 'b', 'before')).toBeNull();
    expect(computeDropOrder(['a', 'b', 'c'], 'a', 'a', 'after')).toBeNull();
    expect(computeDropOrder(['a', 'b'], 'x', 'b', 'after')).toBeNull();
  });

  it('computeMoveOrder 处理上移/下移边界', () => {
    expect(computeMoveOrder(['a', 'b', 'c'], 'b', 'up')).toEqual(['b', 'a', 'c']);
    expect(computeMoveOrder(['a', 'b', 'c'], 'b', 'down')).toEqual(['a', 'c', 'b']);
    expect(computeMoveOrder(['a', 'b', 'c'], 'a', 'up')).toBeNull();
    expect(computeMoveOrder(['a', 'b', 'c'], 'c', 'down')).toBeNull();
  });

  it('applyCategoryOrderToTree 仅重排目标父级兄弟并更新 sortOrder=(i+1)*100', () => {
    const tree = [
      category('a', 100, [category('a1', 100), category('a2', 200)]),
      category('b', 200),
    ];
    const next = applyCategoryOrderToTree(tree, null, ['b', 'a']);
    expect(next.map((node) => node.id)).toEqual(['b', 'a']);
    expect(next.map((node) => node.sortOrder)).toEqual([100, 200]);
    // 子树不受顶级重排影响
    expect(next[1].children.map((node) => node.id)).toEqual(['a1', 'a2']);

    const child = applyCategoryOrderToTree(tree, 'a', ['a2', 'a1']);
    expect(child[0].children.map((node) => node.id)).toEqual(['a2', 'a1']);
    expect(child[0].children.map((node) => node.sortOrder)).toEqual([100, 200]);
  });

  it('applyPromptOrder 与无限查询缓存重排', () => {
    const items = [
      { id: 'p1', sortOrder: 100 },
      { id: 'p2', sortOrder: 200 },
      { id: 'p3', sortOrder: 300 },
    ] as Array<PromptSummary | { id: string; sortOrder: number }>;
    const ordered = applyPromptOrder(items, ['p3', 'p1', 'p2']);
    expect(ordered.map((item) => item.id)).toEqual(['p3', 'p1', 'p2']);
    expect(ordered.map((item) => item.sortOrder)).toEqual([100, 200, 300]);

    const infinite = {
      pages: [
        { items: items.slice(0, 2), nextCursor: 'c1' },
        { items: items.slice(2), nextCursor: null },
      ],
      pageParams: [null, 'c1'],
    };
    const next = applyPromptOrderToInfinite(infinite as never, [
      'p3',
      'p2',
      'p1',
    ]) as typeof infinite;
    expect(next.pages[0].items.map((item) => item.id)).toEqual(['p3', 'p2', 'p1']);
    expect(next.pages[1].items).toEqual([]);
  });
});

describe('标签输入纯函数', () => {
  it('splitTagText 拆分中英文逗号、顿号与空白并去除 # 前缀', () => {
    expect(splitTagText(' #写作, 周报，团队、写作 ')).toEqual(['写作', '周报', '团队', '写作']);
  });

  it('addTagsFromText 去重、限额与长度校验给出中文提示', () => {
    const added = addTagsFromText([], '写作 周报');
    expect(added).toMatchObject({ tags: ['写作', '周报'], error: null, keepText: false });

    const duplicate = addTagsFromText(['写作'], '写作');
    expect(duplicate).toMatchObject({
      tags: ['写作'],
      error: null,
      keepText: false,
      changed: false,
    });

    const tooLong = addTagsFromText([], 'x'.repeat(17));
    expect(tooLong.error).toBe('单个标签不能超过 16 字');
    expect(tooLong.keepText).toBe(true);
    expect(tooLong.tags).toEqual([]);

    const many = Array.from({ length: 8 }, (_, i) => `t${i}`);
    const overflow = addTagsFromText(many, 'extra');
    expect(overflow.error).toBe('标签最多 8 个');
    expect(overflow.keepText).toBe(true);
    expect(overflow.tags).toEqual(many);
  });
});

describe('行内编辑自动尺寸估算（需求 6）', () => {
  it('宽度随文字增长并在 maxWidth 处封顶后改为增高换行', () => {
    const short = estimateAutoSize('短', { maxWidth: 200 });
    const longer = estimateAutoSize('更长的文字内容', { maxWidth: 200 });
    expect(longer.width).toBeGreaterThan(short.width);
    expect(longer.width).toBeLessThanOrEqual(200);
    expect(longer.height).toBe(short.height);

    const wrapped = estimateAutoSize('这是一段非常非常长的固定文字内容需要换行显示', {
      maxWidth: 200,
    });
    expect(wrapped.width).toBe(200);
    expect(wrapped.height).toBeGreaterThan(longer.height);
  });

  it('显式换行增加高度，空文本使用最小尺寸', () => {
    const oneLine = estimateAutoSize('第一行', { maxWidth: 400 });
    const twoLines = estimateAutoSize('第一行\n第二行', { maxWidth: 400 });
    expect(twoLines.height).toBeGreaterThan(oneLine.height);
    expect(twoLines.lines).toBe(2);
    const empty = estimateAutoSize('', { minWidth: 96, minHeight: 28 });
    expect(empty.width).toBeGreaterThanOrEqual(96);
    expect(empty.height).toBeGreaterThanOrEqual(28);
  });
});
