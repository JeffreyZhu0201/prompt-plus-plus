import type { CategoryNode } from '@/lib/workbench/types';

/** 分类树纯函数：渲染、键盘导航与 CRUD 校验共用（PLAN §2.4 / §4.6 最多 3 层）。 */

export const CATEGORY_MAX_DEPTH = 2;

export type FlatCategory = { node: CategoryNode; siblings: CategoryNode[]; index: number };

export function flattenTree(tree: CategoryNode[]): FlattenedNode[] {
  const result: FlattenedNode[] = [];
  const visit = (nodes: CategoryNode[], parent: CategoryNode | null) => {
    for (const node of nodes) {
      result.push({ node, parent });
      visit(node.children, node);
    }
  };
  visit(tree, null);
  return result;
}

export type FlattenedNode = { node: CategoryNode; parent: CategoryNode | null };

/** 考虑折叠状态后实际可见的节点（树键盘导航用）。 */
export function visibleNodes(
  tree: CategoryNode[],
  collapsed: Record<string, boolean>,
): CategoryNode[] {
  const result: CategoryNode[] = [];
  const visit = (nodes: CategoryNode[]) => {
    for (const node of nodes) {
      result.push(node);
      if (!collapsed[node.id] && node.children.length > 0) visit(node.children);
    }
  };
  visit(tree);
  return result;
}

export function findCategory(
  tree: CategoryNode[],
  id: string | null | undefined,
): CategoryNode | null {
  if (!id) return null;
  for (const node of tree) {
    if (node.id === id) return node;
    const found = findCategory(node.children, id);
    if (found) return found;
  }
  return null;
}

/** 解析 URL 里的分类 id：无效时回退到默认分类或第一棵根节点。 */
export function resolveCategory(
  tree: CategoryNode[],
  c: string | null,
  defaultCategoryId?: string | null,
): { category: CategoryNode | null; stale: boolean } {
  if (c) {
    const found = findCategory(tree, c);
    if (found) return { category: found, stale: false };
  }
  const fallback =
    (defaultCategoryId ? findCategory(tree, defaultCategoryId) : null) ?? tree[0] ?? null;
  return { category: fallback, stale: Boolean(c) };
}

export function collectSubtree(node: CategoryNode): CategoryNode[] {
  return [node, ...node.children.flatMap((child) => collectSubtree(child))];
}

export function collectSubtreeIds(node: CategoryNode): string[] {
  return collectSubtree(node).map((item) => item.id);
}

export function countSubtreeTemplates(node: CategoryNode): number {
  return collectSubtree(node).reduce((sum, item) => sum + item.templateCount, 0);
}

export function subtreeHeight(node: CategoryNode): number {
  if (node.children.length === 0) return 0;
  return 1 + Math.max(...node.children.map((child) => subtreeHeight(child)));
}

/** 把 categoryId 映射为所属分类，用于搜索结果的分类分组与面包屑。 */
export function categoryIndex(
  tree: CategoryNode[],
): Map<string, { node: CategoryNode; order: number }> {
  const map = new Map<string, { node: CategoryNode; order: number }>();
  flattenTree(tree).forEach(({ node }, order) => map.set(node.id, { node, order }));
  return map;
}

export type MoveTarget = {
  id: string | null;
  label: string;
  depth: number;
  isCurrentParent: boolean;
};

/**
 * 合法的新父级：不能是自己或自己的子孙；移动后整棵子树不超过 3 层。
 * `null` 表示移到顶级（根）。
 */
export function validMoveTargets(tree: CategoryNode[], node: CategoryNode): MoveTarget[] {
  const blocked = new Set(collectSubtreeIds(node));
  const height = subtreeHeight(node);
  const currentParent = node.parentId;
  const targets: MoveTarget[] = [];

  if (0 + height <= CATEGORY_MAX_DEPTH) {
    targets.push({
      id: null,
      label: '顶级分类（不设父级）',
      depth: -1,
      isCurrentParent: currentParent === null,
    });
  }

  for (const { node: candidate } of flattenTree(tree)) {
    if (blocked.has(candidate.id)) continue;
    if (candidate.depth + 1 + height > CATEGORY_MAX_DEPTH) continue;
    targets.push({
      id: candidate.id,
      label: `${'　'.repeat(candidate.depth + 1)}${candidate.name}`,
      depth: candidate.depth,
      isCurrentParent: currentParent === candidate.id,
    });
  }
  return targets;
}

/** 找到某节点所在兄弟组（含父级 id 与当前下标）。 */
export function siblingGroup(
  tree: CategoryNode[],
  nodeId: string,
): { siblings: CategoryNode[]; index: number; parentId: string | null } | null {
  const found = flattenTree(tree).find((item) => item.node.id === nodeId);
  if (!found) return null;
  const siblings = found.parent ? found.parent.children : tree;
  return {
    siblings,
    index: siblings.findIndex((item) => item.id === nodeId),
    parentId: found.parent?.id ?? null,
  };
}

/** 上移/下移时返回换位后的目标（无相邻节点时为 null）。 */
export function neighborSibling(
  tree: CategoryNode[],
  nodeId: string,
  direction: 'up' | 'down',
): { siblings: CategoryNode[]; index: number; target: CategoryNode } | null {
  const found = flattenTree(tree).find((item) => item.node.id === nodeId);
  if (!found) return null;
  const siblings = found.parent ? found.parent.children : tree;
  const index = siblings.findIndex((item) => item.id === nodeId);
  const swapIndex = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || swapIndex < 0 || swapIndex >= siblings.length) return null;
  return { siblings, index, target: siblings[swapIndex] };
}

/**
 * 计算同级重新排序后的 sortOrder（步长 100）。
 * 仅返回需要更新的节点，避免无谓 PATCH。
 */
export function reorderPlan(
  siblings: CategoryNode[],
  index: number,
  direction: 'up' | 'down',
): Array<{ id: string; sortOrder: number }> {
  const swapIndex = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || swapIndex < 0 || swapIndex >= siblings.length) return [];
  const ordered = siblings.map((item) => ({ id: item.id, sortOrder: item.sortOrder }));
  const [moved] = ordered.splice(index, 1);
  ordered.splice(swapIndex, 0, moved);
  return ordered
    .map((item, i) => ({ id: item.id, sortOrder: (i + 1) * 100 }))
    .filter((item) => {
      const before = siblings.find((sibling) => sibling.id === item.id);
      return before ? before.sortOrder !== item.sortOrder : true;
    });
}

/** 分类下拉选项：按树前序排列，用全角空格缩进。 */
export function categoryOptions(tree: CategoryNode[]): Array<{ id: string; label: string }> {
  return flattenTree(tree).map(({ node }) => ({
    id: node.id,
    label: `${'　'.repeat(node.depth)}${node.name}`,
  }));
}
