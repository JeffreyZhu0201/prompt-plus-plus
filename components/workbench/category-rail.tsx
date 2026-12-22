'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';

import { CategoryTree, type CategoryAction } from '@/components/workbench/category-tree';
import { EmptyState, ErrorPanel, InlineError, SkeletonRows } from '@/components/ui/feedback';
import { Tip } from '@/components/ui/tooltip';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage } from '@/lib/api/client';
import { categoriesQueryOptions } from '@/lib/query/client';
import { siblingGroup } from '@/lib/workbench/category-tree';
import type { CategoryNode } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

const CategoryNameDialog = dynamic(
  () => import('@/components/workbench/category-dialogs').then((mod) => mod.CategoryNameDialog),
  { ssr: false },
);
const CategoryMoveDialog = dynamic(
  () => import('@/components/workbench/category-dialogs').then((mod) => mod.CategoryMoveDialog),
  { ssr: false },
);
const CategoryDeleteDialog = dynamic(
  () => import('@/components/workbench/category-dialogs').then((mod) => mod.CategoryDeleteDialog),
  { ssr: false },
);

type DialogState =
  | { kind: 'create'; parent: CategoryNode | null }
  | { kind: 'rename'; node: CategoryNode }
  | { kind: 'move'; node: CategoryNode }
  | { kind: 'delete'; node: CategoryNode };

type CategoryRailProps = {
  workspaceId: string;
  selectedId: string | null;
  canEdit: boolean;
  first?: boolean;
  onSelect: (categoryId: string) => void;
};

/**
 * 第 1 列：分类目录（PLAN §2.4 / §6.3）。
 * 分类 CRUD 全部在列内完成：新建（顶级/子级）、重命名、上移/下移、移动、删除。
 */
export function CategoryRail({
  workspaceId,
  selectedId,
  canEdit,
  first = false,
  onSelect,
}: CategoryRailProps) {
  const queryClient = useQueryClient();
  const treeQuery = useQuery(categoriesQueryOptions(workspaceId));
  const tree = treeQuery.data ?? [];

  const collapsed = useWorkbenchStore((state) => state.collapsed);
  const toggleCollapsed = useWorkbenchStore((state) => state.toggleCollapsed);
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const reorderInFlightRef = useRef(false);

  function reorderSiblings(parentId: string | null, orderedIds: string[]) {
    if (reorderInFlightRef.current) return;
    reorderInFlightRef.current = true;
    void import('@/lib/workbench/reorder-client')
      .then(({ reorderCategoriesWithFeedback }) =>
        reorderCategoriesWithFeedback({ queryClient, workspaceId, parentId, orderedIds }),
      )
      .finally(() => {
        reorderInFlightRef.current = false;
      });
  }

  async function handleAction(action: CategoryAction) {
    if (action.type === 'move-up' || action.type === 'move-down') {
      const direction = action.type === 'move-up' ? 'up' : 'down';
      const group = siblingGroup(tree, action.node.id);
      if (!group || reorderInFlightRef.current) return;
      const { computeMoveOrder } = await import('@/lib/workbench/reorder');
      const order = computeMoveOrder(
        group.siblings.map((item) => item.id),
        action.node.id,
        direction,
      );
      if (!order) return;
      reorderSiblings(group.parentId, order);
      return;
    }
    if (action.type === 'create-child') {
      if (action.node.depth >= 2) {
        pushToast('分类最多 3 层', 'error');
        return;
      }
      setDialog({ kind: 'create', parent: action.node });
      return;
    }
    if (action.type === 'rename') setDialog({ kind: 'rename', node: action.node });
    if (action.type === 'move') setDialog({ kind: 'move', node: action.node });
    if (action.type === 'delete') setDialog({ kind: 'delete', node: action.node });
  }

  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <section
      className={
        first
          ? 'workbench__column workbench__column--first workbench__categories'
          : 'workbench__column workbench__categories'
      }
      aria-label="分类目录"
    >
      <div className="column-header">
        <span className="column-header__title">分类</span>
        <span className="column-header__spacer" />
        {canEdit ? (
          <Tip label="新建顶级分类">
            <button
              type="button"
              className="icon-btn"
              aria-label="新建分类"
              onClick={() => setDialog({ kind: 'create', parent: null })}
            >
              <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </Tip>
        ) : null}
      </div>

      <div className="column-body column-body--list">
        {treeQuery.isPending ? (
          <SkeletonRows count={6} rowClassName="skeleton-rows--tree" label="正在加载分类" />
        ) : treeQuery.isError && !treeQuery.data ? (
          <ErrorPanel
            title="分类加载失败"
            message={apiErrorMessage(treeQuery.error)}
            onRetry={() => void treeQuery.refetch()}
          />
        ) : tree.length === 0 ? (
          <EmptyState message="还没有分类。新建第一个分类，把提示词收进来。">
            {canEdit ? (
              <button
                type="button"
                className="btn-line btn-line--sm"
                onClick={() => setDialog({ kind: 'create', parent: null })}
              >
                新建分类
              </button>
            ) : null}
          </EmptyState>
        ) : (
          <CategoryTree
            tree={tree}
            selectedId={selectedId}
            collapsed={collapsed}
            canEdit={canEdit}
            onToggle={toggleCollapsed}
            onSelect={onSelect}
            onAction={handleAction}
            onReorder={reorderSiblings}
          />
        )}

        {treeQuery.isError && treeQuery.data ? (
          <InlineError message="分类刷新失败" onRetry={() => void treeQuery.refetch()} />
        ) : null}

        {tree.length > 0 && canEdit ? (
          <button
            type="button"
            className="ghost-btn tree-add"
            onClick={() => setDialog({ kind: 'create', parent: null })}
          >
            <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
            新建分类
          </button>
        ) : null}
      </div>

      {dialog?.kind === 'create' ? (
        <CategoryNameDialog
          mode="create"
          workspaceId={workspaceId}
          parent={dialog.parent}
          onOpenChange={closeDialog}
        />
      ) : null}
      {dialog?.kind === 'rename' ? (
        <CategoryNameDialog
          mode="rename"
          workspaceId={workspaceId}
          node={dialog.node}
          onOpenChange={closeDialog}
        />
      ) : null}
      {dialog?.kind === 'move' ? (
        <CategoryMoveDialog
          workspaceId={workspaceId}
          tree={tree}
          node={dialog.node}
          onOpenChange={closeDialog}
        />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <CategoryDeleteDialog
          workspaceId={workspaceId}
          node={dialog.node}
          onOpenChange={closeDialog}
        />
      ) : null}
    </section>
  );
}
