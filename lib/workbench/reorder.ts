import type { InfiniteData } from '@tanstack/react-query';

import type { CategoryNode } from '@/lib/workbench/types';

/**
 * 拖拽 / 键盘排序的纯函数（2026-12-22 优化）：
 * - 拖放位置计算（同父级/同分类内）；
 * - 乐观缓存更新（分类树、模板无限列表）；
 * - 不发起任何网络请求，网络调用由组件层负责。
 */
export type DropPosition = 'before' | 'after';

export function moveItem<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex < 0 || fromIndex >= items.length) return [...items];
  const clampedTo = Math.max(0, Math.min(items.length - 1, toIndex));
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(clampedTo, 0, moved);
  return next;
}

/** 计算把 draggedId 拖到 targetId 前/后的完整同级 id 顺序；无变化或不同列表返回 null。 */
export function computeDropOrder(
  ids: string[],
  draggedId: string,
  targetId: string,
  position: DropPosition,
): string[] | null {
  if (draggedId === targetId) return null;
  const from = ids.indexOf(draggedId);
  const target = ids.indexOf(targetId);
  if (from === -1 || target === -1) return null;
  const remaining = ids.filter((id) => id !== draggedId);
  const targetIndex = remaining.indexOf(targetId);
  const insertAt = position === 'before' ? targetIndex : targetIndex + 1;
  remaining.splice(insertAt, 0, draggedId);
  if (remaining.every((id, index) => id === ids[index])) return null;
  return remaining;
}

/** 键盘 Alt+↑/↓：在同级中上移/下移一位。 */
export function computeMoveOrder(
  ids: string[],
  id: string,
  direction: 'up' | 'down',
): string[] | null {
  const index = ids.indexOf(id);
  if (index === -1) return null;
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= ids.length) return null;
  return moveItem(ids, index, target);
}

function walkCategoryLevel(
  nodes: CategoryNode[],
  currentParentId: string | null,
  targetParentId: string | null,
  orderedIds: string[],
): CategoryNode[] {
  if (currentParentId === targetParentId) {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const ordered: CategoryNode[] = [];
    for (const id of orderedIds) {
      const node = byId.get(id);
      if (node) {
        ordered.push(node);
        byId.delete(id);
      }
    }
    for (const node of nodes) if (byId.has(node.id)) ordered.push(node);
    return ordered.map((node, index) => ({
      ...node,
      sortOrder: (index + 1) * 100,
      children: walkCategoryLevel(node.children, node.id, targetParentId, orderedIds),
    }));
  }
  return nodes.map((node) => ({
    ...node,
    children: walkCategoryLevel(node.children, node.id, targetParentId, orderedIds),
  }));
}

/** 乐观更新分类树：把 parentId 下的兄弟按 orderedIds 重排并写 sortOrder=(i+1)*100。 */
export function applyCategoryOrderToTree(
  tree: CategoryNode[],
  parentId: string | null,
  orderedIds: string[],
): CategoryNode[] {
  return walkCategoryLevel(tree, null, parentId, orderedIds);
}

export function applyPromptOrder<T extends { id: string; sortOrder?: number }>(
  items: T[],
  orderedIds: string[],
): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const ordered: T[] = [];
  for (const id of orderedIds) {
    const item = byId.get(id);
    if (item) {
      ordered.push(item);
      byId.delete(id);
    }
  }
  for (const item of items) if (byId.has(item.id)) ordered.push(item);
  return ordered.map((item, index) => ({ ...item, sortOrder: (index + 1) * 100 }));
}

export type PromptListPage = {
  items: Array<{ id: string; sortOrder?: number }>;
  nextCursor: string | null;
};

/** 乐观更新模板无限查询缓存：把所有页合并为一页（排序时要求已加载全部分类模板）。 */
export function applyPromptOrderToInfinite<T extends { id: string; sortOrder?: number }>(
  data: InfiniteData<{ items: T[]; nextCursor: string | null }, string | null>,
  orderedIds: string[],
): InfiniteData<{ items: T[]; nextCursor: string | null }, string | null> {
  const flat = data.pages.flatMap((page) => page.items);
  const reordered = applyPromptOrder(flat, orderedIds);
  return {
    ...data,
    pages: data.pages.map((page, index) => ({
      ...page,
      items: index === 0 ? reordered : [],
    })),
  };
}
