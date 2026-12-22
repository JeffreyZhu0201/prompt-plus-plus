'use client';

import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  FolderInput,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  Fragment,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

import {
  ContextContent,
  ContextItem,
  ContextSeparator,
  ContextTrigger,
  ContextMenu,
  DropdownContent,
  DropdownItem,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from '@/components/ui/menu';
import { cn } from '@/lib/utils/cn';
import { siblingGroup, visibleNodes } from '@/lib/workbench/category-tree';
import type { DropPosition } from '@/lib/workbench/reorder';
import type { CategoryNode } from '@/lib/workbench/types';

export type CategoryAction =
  | { type: 'create-child'; node: CategoryNode }
  | { type: 'rename'; node: CategoryNode }
  | { type: 'move'; node: CategoryNode }
  | { type: 'move-up'; node: CategoryNode }
  | { type: 'move-down'; node: CategoryNode }
  | { type: 'delete'; node: CategoryNode };

type CategoryTreeProps = {
  tree: CategoryNode[];
  selectedId: string | null;
  collapsed: Record<string, boolean>;
  canEdit: boolean;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
  onAction: (action: CategoryAction) => void;
  /** 同父级兄弟拖拽重排（乐观更新由父级完成）。 */
  onReorder?: (parentId: string | null, orderedIds: string[]) => void;
};

type ActionConfig = {
  key: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  separatorBefore?: boolean;
  run: () => void;
};

function buildActions(
  node: CategoryNode,
  siblings: CategoryNode[],
  onAction: (action: CategoryAction) => void,
): ActionConfig[] {
  const index = siblings.findIndex((item) => item.id === node.id);
  const atDepthLimit = node.depth >= 2;
  const actions: ActionConfig[] = [
    {
      key: 'create-child',
      label: '新建子分类',
      icon: <FolderPlus size={14} strokeWidth={1.5} aria-hidden="true" />,
      disabled: atDepthLimit,
      title: atDepthLimit ? '最多 3 层分类' : undefined,
      run: () => onAction({ type: 'create-child', node }),
    },
    {
      key: 'rename',
      label: '重命名',
      icon: <Pencil size={14} strokeWidth={1.5} aria-hidden="true" />,
      run: () => onAction({ type: 'rename', node }),
    },
    {
      key: 'move-up',
      label: '上移',
      icon: <ArrowUp size={14} strokeWidth={1.5} aria-hidden="true" />,
      disabled: index <= 0,
      separatorBefore: true,
      run: () => onAction({ type: 'move-up', node }),
    },
    {
      key: 'move-down',
      label: '下移',
      icon: <ArrowDown size={14} strokeWidth={1.5} aria-hidden="true" />,
      disabled: index < 0 || index >= siblings.length - 1,
      run: () => onAction({ type: 'move-down', node }),
    },
    {
      key: 'move',
      label: '移动到…',
      icon: <FolderInput size={14} strokeWidth={1.5} aria-hidden="true" />,
      run: () => onAction({ type: 'move', node }),
    },
    {
      key: 'delete',
      label: '删除',
      icon: <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />,
      danger: true,
      separatorBefore: true,
      run: () => onAction({ type: 'delete', node }),
    },
  ];
  return actions;
}

function renderActions(kind: 'dropdown' | 'context', actions: ActionConfig[]) {
  if (kind === 'dropdown') {
    return actions.map((action) => (
      <Fragment key={action.key}>
        {action.separatorBefore ? <DropdownSeparator /> : null}
        <DropdownItem
          icon={action.icon}
          danger={action.danger}
          disabled={action.disabled}
          title={action.title}
          onSelect={() => action.run()}
        >
          {action.label}
        </DropdownItem>
      </Fragment>
    ));
  }
  return actions.map((action) => (
    <Fragment key={action.key}>
      {action.separatorBefore ? <ContextSeparator /> : null}
      <ContextItem
        icon={action.icon}
        danger={action.danger}
        disabled={action.disabled}
        onSelect={() => action.run()}
      >
        {action.label}
      </ContextItem>
    </Fragment>
  ));
}

/**
 * 分类树（受控展示组件，PLAN §2.4 / §3.7）：
 * - 3 层缩进（每层 16px），可展开折叠，模板计数；
 * - 选中态 paper-100 + 2px 竖条；`⋯` 菜单与右键菜单共用同一组动作；
 * - roving tabindex：↑↓ 在当前可见节点间移动并切换选中，←→ 折叠/展开。
 */
export function CategoryTree({
  tree,
  selectedId,
  collapsed,
  canEdit,
  onToggle,
  onSelect,
  onAction,
  onReorder,
}: CategoryTreeProps) {
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    targetId: string;
    position: DropPosition;
  } | null>(null);
  const visible = useMemo(() => visibleNodes(tree, collapsed), [tree, collapsed]);
  const tabStopId =
    selectedId && visible.some((node) => node.id === selectedId)
      ? selectedId
      : (visible[0]?.id ?? null);

  function focusNode(id: string) {
    onSelect(id);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        rowRefs.current.get(id)?.focus();
      });
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>, node: CategoryNode) {
    // 行内的折叠按钮/操作菜单按钮自行处理键盘事件
    if ((event.target as HTMLElement).closest('button')) return;
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      event.stopPropagation();
      if (canEdit) onAction({ type: event.key === 'ArrowUp' ? 'move-up' : 'move-down', node });
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      const index = visible.findIndex((item) => item.id === node.id);
      const next = visible[index + (event.key === 'ArrowDown' ? 1 : -1)];
      if (next) focusNode(next.id);
      return;
    }
    if (event.key === 'ArrowRight') {
      if (node.children.length > 0 && collapsed[node.id]) {
        event.preventDefault();
        onToggle(node.id);
      }
      return;
    }
    if (event.key === 'ArrowLeft') {
      if (node.children.length > 0 && !collapsed[node.id]) {
        event.preventDefault();
        onToggle(node.id);
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(node.id);
    }
  }

  function resetDrag() {
    setDragId(null);
    setDropTarget(null);
  }

  function handleDragStart(event: DragEvent<HTMLDivElement>, node: CategoryNode) {
    if (!canEdit || !onReorder) return;
    event.stopPropagation();
    setDragId(node.id);
    setDropTarget(null);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', node.id);
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>, node: CategoryNode) {
    if (!canEdit || !onReorder || !dragId || dragId === node.id) return;
    const dragged = siblingGroup(tree, dragId);
    const target = siblingGroup(tree, node.id);
    // 仅允许同父级兄弟之间拖动；跨父级仍走「移动到…」
    if (!dragged || !target || dragged.parentId !== target.parentId) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const position: DropPosition =
      rect.height > 0 && event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    if (dropTarget?.targetId !== node.id || dropTarget.position !== position) {
      setDropTarget({ targetId: node.id, position });
    }
  }

  async function handleDrop(event: DragEvent<HTMLDivElement>, node: CategoryNode) {
    if (!canEdit || !onReorder || !dragId) return;
    const dragged = siblingGroup(tree, dragId);
    const target = siblingGroup(tree, node.id);
    if (!dragged || !target || dragged.parentId !== target.parentId) {
      resetDrag();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const position = dropTarget?.targetId === node.id ? dropTarget.position : 'after';
    const { computeDropOrder } = await import('@/lib/workbench/reorder');
    const order = computeDropOrder(
      target.siblings.map((item) => item.id),
      dragId,
      node.id,
      position,
    );
    resetDrag();
    if (order) onReorder(target.parentId, order);
  }

  function renderNode(node: CategoryNode, siblings: CategoryNode[]) {
    const hasChildren = node.children.length > 0;
    const isCollapsed = Boolean(collapsed[node.id]);
    const selected = selectedId === node.id;
    const paddingLeft = 12 + node.depth * 16;
    const actions = canEdit ? buildActions(node, siblings, onAction) : [];

    const row = (
      <div
        ref={(element) => {
          if (element) rowRefs.current.set(node.id, element);
          else rowRefs.current.delete(node.id);
        }}
        className={cn('tree-row list-row', selected && 'list-row--selected')}
        style={{ paddingLeft }}
        role="treeitem"
        aria-selected={selected}
        aria-expanded={hasChildren ? !isCollapsed : undefined}
        aria-level={node.depth + 1}
        tabIndex={node.id === tabStopId ? 0 : -1}
        data-category-id={node.id}
        data-dragging={dragId === node.id ? 'true' : undefined}
        data-drop={dropTarget?.targetId === node.id ? dropTarget.position : undefined}
        draggable={canEdit && Boolean(onReorder)}
        onDragStart={(event) => handleDragStart(event, node)}
        onDragOver={(event) => handleDragOver(event, node)}
        onDrop={(event) => handleDrop(event, node)}
        onDragEnd={resetDrag}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('button')) return;
          onSelect(node.id);
        }}
        onKeyDown={(event) => handleKeyDown(event, node)}
      >
        {hasChildren ? (
          <button
            type="button"
            className="tree-toggle"
            style={{ left: paddingLeft - 16 }}
            tabIndex={-1}
            aria-label={`${isCollapsed ? '展开' : '折叠'} ${node.name}`}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(node.id);
            }}
          >
            <ChevronRight
              size={12}
              strokeWidth={1.5}
              aria-hidden="true"
              className={cn('tree-toggle__icon', !isCollapsed && 'tree-toggle__icon--open')}
            />
          </button>
        ) : null}
        <span className="tree-row__label list-row__title">{node.name}</span>
        <span className="tree-row__count">{node.templateCount}</span>
        {canEdit ? (
          <DropdownMenu>
            <DropdownTrigger asChild>
              <button
                type="button"
                className="row-menu-btn"
                aria-label={`${node.name} 的分类操作`}
                title="分类操作"
                tabIndex={selected ? 0 : -1}
                onClick={(event) => event.stopPropagation()}
              >
                <MoreHorizontal size={15} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </DropdownTrigger>
            <DropdownContent align="start">{renderActions('dropdown', actions)}</DropdownContent>
          </DropdownMenu>
        ) : null}
      </div>
    );

    const wrapped = canEdit ? (
      <ContextMenu>
        <ContextTrigger asChild>{row}</ContextTrigger>
        <ContextContent>{renderActions('context', actions)}</ContextContent>
      </ContextMenu>
    ) : (
      row
    );

    return (
      <li key={node.id} role="none" className="tree-item">
        {wrapped}
        {hasChildren && !isCollapsed ? (
          <ul className="tree-children" role="group">
            {node.children.map((child) => renderNode(child, node.children))}
          </ul>
        ) : null}
      </li>
    );
  }

  return (
    <ul className="list tree" role="tree" aria-label="分类树">
      {tree.map((node) => renderNode(node, tree))}
    </ul>
  );
}
