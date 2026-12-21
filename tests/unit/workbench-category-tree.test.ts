import { describe, expect, it } from 'vitest';

import {
  categoryIndex,
  categoryOptions,
  collectSubtreeIds,
  countSubtreeTemplates,
  findCategory,
  flattenTree,
  neighborSibling,
  reorderPlan,
  resolveCategory,
  subtreeHeight,
  validMoveTargets,
  visibleNodes,
} from '@/lib/workbench/category-tree';
import type { CategoryNode } from '@/lib/workbench/types';

function node(
  id: string,
  name: string,
  depth: number,
  parentId: string | null,
  templateCount = 0,
  children: CategoryNode[] = [],
): CategoryNode {
  return {
    id,
    parentId,
    name,
    path: name,
    depth,
    sortOrder: (depth + 1) * 10,
    templateCount,
    children,
  };
}

function fixture(): CategoryNode[] {
  return [
    node('a', '我的模板', 0, null, 2, [
      node('a1', '写作', 1, 'a', 1, [node('a1x', '公众号', 2, 'a1', 0)]),
      node('a2', '工作', 1, 'a', 0),
    ]),
    node('b', '生活', 0, null, 0, []),
  ];
}

describe('category tree helpers (PLAN §2.4 / §4.6)', () => {
  it('flattens preorder with parents and indents options by depth', () => {
    const tree = fixture();
    expect(flattenTree(tree).map((item) => item.node.id)).toEqual(['a', 'a1', 'a1x', 'a2', 'b']);
    expect(flattenTree(tree)[1].parent?.id).toBe('a');
    expect(categoryOptions(tree)).toEqual([
      { id: 'a', label: '我的模板' },
      { id: 'a1', label: '　写作' },
      { id: 'a1x', label: '　　公众号' },
      { id: 'a2', label: '　工作' },
      { id: 'b', label: '生活' },
    ]);
  });

  it('hides children of collapsed nodes when walking visible nodes', () => {
    const tree = fixture();
    expect(visibleNodes(tree, { a: true }).map((item) => item.id)).toEqual(['a', 'b']);
    expect(visibleNodes(tree, { a1: true }).map((item) => item.id)).toEqual(['a', 'a1', 'a2', 'b']);
    expect(visibleNodes(tree, {}).map((item) => item.id)).toHaveLength(5);
  });

  it('resolves categories with default fallback and stale flag', () => {
    const tree = fixture();
    expect(findCategory(tree, 'a1x')?.name).toBe('公众号');
    expect(resolveCategory(tree, 'b')).toEqual({ category: tree[1], stale: false });
    expect(resolveCategory(tree, 'missing')).toEqual({ category: tree[0], stale: true });
    expect(resolveCategory(tree, null, 'a2').category?.id).toBe('a2');
    expect(resolveCategory(tree, 'b', 'a').category?.id).toBe('b');
    expect(resolveCategory([], 'x').category).toBeNull();
  });

  it('collects subtree ids, counts templates and computes height', () => {
    const tree = fixture();
    expect(collectSubtreeIds(tree[0])).toEqual(['a', 'a1', 'a1x', 'a2']);
    expect(countSubtreeTemplates(tree[0])).toBe(3);
    expect(subtreeHeight(tree[0])).toBe(2);
    expect(subtreeHeight(tree[0].children[0])).toBe(1);
    expect(subtreeHeight(tree[1])).toBe(0);
  });

  it('offers only valid move targets (no cycles, no >3 levels)', () => {
    const tree = fixture();
    const writing = findCategory(tree, 'a1')!;
    const targets = validMoveTargets(tree, writing);
    const ids = targets.map((target) => target.id);
    // 写作带一层子分类：只能放到根或深度 0 的节点下；a2 在深度 1，会超过 3 层
    expect(ids).toEqual([null, 'a', 'b']);
    expect(ids).not.toContain('a1');
    expect(ids).not.toContain('a1x');
    expect(targets.find((target) => target.id === 'a')?.isCurrentParent).toBe(true);

    const leaf = findCategory(tree, 'a2')!;
    const leafTargets = validMoveTargets(tree, leaf).map((target) => target.id);
    // 叶子节点可以挂到深度 1 的 a1，但不能挂到深度 2 的 a1x（会变成第 4 层）
    expect(leafTargets).toContain('a1');
    expect(leafTargets).not.toContain('a1x');
  });

  it('computes sibling neighbors and minimal reorder plans', () => {
    const tree = fixture();
    expect(neighborSibling(tree, 'a1', 'up')).toBeNull();
    const down = neighborSibling(tree, 'a1', 'down');
    expect(down?.target.id).toBe('a2');
    expect(down?.index).toBe(0);

    const siblings = tree[0].children;
    // 给不同 sortOrder 以观察最小更新
    const ordered = siblings.map((item, index) => ({ ...item, sortOrder: (index + 1) * 100 }));
    const plan = reorderPlan(ordered, 1, 'up');
    expect(plan).toEqual([
      { id: 'a2', sortOrder: 100 },
      { id: 'a1', sortOrder: 200 },
    ]);
    expect(reorderPlan(ordered, 0, 'up')).toEqual([]);
  });

  it('indexes category order for search grouping', () => {
    const index = categoryIndex(fixture());
    expect(index.get('a1x')).toMatchObject({ order: 2 });
    expect(index.get('a1x')?.node.name).toBe('公众号');
  });
});
