'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpDown, Plus, Search, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';

import { TemplateRow, type TemplateRowDrag } from '@/components/workbench/template-row';
import { EmptyState, ErrorPanel, InlineError, SkeletonRows } from '@/components/ui/feedback';
import {
  DropdownContent,
  DropdownLabel,
  DropdownMenu,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownTrigger,
} from '@/components/ui/menu';
import { Tip } from '@/components/ui/tooltip';
import { apiErrorMessage, type PromptListParams } from '@/lib/api/client';
import { promptsInfiniteQueryOptions } from '@/lib/query/client';
import { cn } from '@/lib/utils/cn';
import { categoryIndex } from '@/lib/workbench/category-tree';
import type { DropPosition } from '@/lib/workbench/reorder';
import type { PromptSort, PromptSummary, CategoryNode, PromptScope } from '@/lib/workbench/types';
import { SORT_OPTIONS, type WorkbenchQueryPatch } from '@/lib/workbench/url-state';
import { useWorkbenchStore } from '@/stores/workbench-store';

const MoveTemplateDialog = dynamic(
  () => import('@/components/workbench/template-move-dialog').then((mod) => mod.MoveTemplateDialog),
  { ssr: false },
);

type TemplateListProps = {
  workspaceId: string;
  categories: CategoryNode[];
  selectedCategoryId: string | null;
  selectedPromptId: string | null;
  q: string;
  sort: PromptSort;
  scope: PromptScope;
  canEdit: boolean;
  onQueryChange: (patch: WorkbenchQueryPatch) => void;
  onSelectPrompt: (promptId: string) => void;
};

/**
 * 第 2 列：模板列表（PLAN §3.3 / §6.3）。
 * - 默认展示「当前分类 + 子分类」；列头可切换「含子 / 仅当前」与排序；
 * - 搜索为 workspace 全量（标题/描述/标签），结果按分类分组；
 * - 游标分页，nextCursor 驱动「加载更多」；
 * - 空态、骨架、错误态（保留已缓存列表）。
 */
export function TemplateList({
  workspaceId,
  categories,
  selectedCategoryId,
  selectedPromptId,
  q,
  sort,
  scope,
  canEdit,
  onQueryChange,
  onSelectPrompt,
}: TemplateListProps) {
  const queryClient = useQueryClient();
  const openPromptDialog = useWorkbenchStore((state) => state.openPromptDialog);
  const searchFocusNonce = useWorkbenchStore((state) => state.searchFocusNonce);
  const searchCloseNonce = useWorkbenchStore((state) => state.searchCloseNonce);

  const [searchOpen, setSearchOpen] = useState(q.length > 0);
  const [searchText, setSearchText] = useState(q);
  const [moveOpen, setMoveOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    targetId: string;
    position: DropPosition;
  } | null>(null);
  const actionInFlightRef = useRef(false);

  const params: PromptListParams = {
    workspaceId,
    categoryId: q ? null : selectedCategoryId,
    q,
    sort,
    includeChildren: scope === 'children',
  };
  const query = useInfiniteQuery(promptsInfiniteQueryOptions(params));
  const listKey = promptsInfiniteQueryOptions(params).queryKey;

  // URL → 输入框同步（返回/前进、清除搜索、分类切换等）
  useEffect(() => {
    setSearchText(q);
    if (q) setSearchOpen(true);
  }, [q]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // 顶栏搜索按钮 / ⌘K：打开并聚焦
  useEffect(() => {
    if (searchFocusNonce === 0) return;
    setSearchOpen(true);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [searchFocusNonce]);

  // 切换分类等外部动作：收起搜索框
  useEffect(() => {
    if (searchCloseNonce === 0) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setSearchOpen(false);
    setSearchText('');
  }, [searchCloseNonce]);

  const items = useMemo(() => {
    const seen = new Set<string>();
    const result: PromptSummary[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        result.push(item);
      }
    }
    return result;
  }, [query.data]);

  const hiddenItemCount = useMemo(() => {
    if (!q || !selectedPromptId) return 0;
    return items.some((item) => item.id === selectedPromptId) ? 0 : 1;
  }, [items, q, selectedPromptId]);

  const catIndex = useMemo(() => categoryIndex(categories), [categories]);
  const groups = useMemo(() => {
    if (!q) return null;
    const byCategory = new Map<string, PromptSummary[]>();
    for (const item of items) {
      const list = byCategory.get(item.categoryId) ?? [];
      list.push(item);
      byCategory.set(item.categoryId, list);
    }
    return Array.from(byCategory.entries())
      .map(([categoryId, list]) => ({
        categoryId,
        name: catIndex.get(categoryId)?.node.name ?? '未分类',
        order: catIndex.get(categoryId)?.order ?? Number.MAX_SAFE_INTEGER,
        items: list,
      }))
      .sort((a, b) => a.order - b.order);
  }, [q, items, catIndex]);

  const displayedIds = useMemo(() => {
    if (!groups) return items.map((item) => item.id);
    return groups.flatMap((group) => group.items.map((item) => item.id));
  }, [groups, items]);

  const tabStopId = displayedIds.includes(selectedPromptId ?? '')
    ? (selectedPromptId as string)
    : (displayedIds[0] ?? null);

  const sortLabel = SORT_OPTIONS.find((option) => option.value === sort)?.label ?? '最近更新';

  async function duplicatePrompt(prompt: PromptSummary) {
    if (actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    try {
      const { duplicatePromptWithFeedback } = await import('@/lib/workbench/duplicate-client');
      await duplicatePromptWithFeedback(queryClient, workspaceId, prompt.id, onSelectPrompt);
    } finally {
      actionInFlightRef.current = false;
    }
  }

  function commitQuery(value: string) {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = value.trim();
    if (next !== q) onQueryChange({ q: next });
  }

  function scheduleQuery(value: string) {
    setSearchText(value);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const next = value.trim();
      if (next !== q) onQueryChange({ q: next });
    }, 300);
  }

  function closeSearch() {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setSearchOpen(false);
    setSearchText('');
    if (q) onQueryChange({ q: '' });
  }

  function handleRowKeyDown(event: KeyboardEvent<HTMLDivElement>, id: string) {
    if ((event.target as HTMLElement).closest('button')) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      const index = displayedIds.indexOf(id);
      const next = displayedIds[index + (event.key === 'ArrowDown' ? 1 : -1)];
      if (next) {
        onSelectPrompt(next);
        window.requestAnimationFrame(() => rowRefs.current.get(next)?.focus());
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelectPrompt(id);
    }
  }

  function registerRef(id: string, element: HTMLDivElement | null) {
    if (element) rowRefs.current.set(id, element);
    else rowRefs.current.delete(id);
  }

  const hasNextPage = Boolean(query.hasNextPage);
  /** 拖拽重排仅在「手动排序 + 仅当前分类 + 非搜索 + 已加载全部」时可用。 */
  const canReorder =
    canEdit &&
    sort === 'manual' &&
    !q &&
    scope === 'self' &&
    Boolean(selectedCategoryId) &&
    !hasNextPage &&
    !query.isPending;

  function resetDrag() {
    setDragId(null);
    setDropTarget(null);
  }

  async function commitReorder(orderedIds: string[]) {
    if (!selectedCategoryId || actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    try {
      const { reorderPromptsWithFeedback } = await import('@/lib/workbench/reorder-client');
      await reorderPromptsWithFeedback({
        queryClient,
        workspaceId,
        categoryId: selectedCategoryId,
        listKey,
        orderedIds,
      });
    } finally {
      actionInFlightRef.current = false;
    }
  }

  function dragPropsFor(prompt: PromptSummary): TemplateRowDrag {
    return {
      enabled: canReorder && items.length > 1,
      dragging: dragId === prompt.id,
      dropPosition: dropTarget?.targetId === prompt.id ? dropTarget.position : null,
      onDragStart: (event: DragEvent<HTMLDivElement>) => {
        if (!canReorder) return;
        event.stopPropagation();
        setDragId(prompt.id);
        setDropTarget(null);
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', prompt.id);
        }
      },
      onDragOver: (event: DragEvent<HTMLDivElement>) => {
        if (!canReorder || !dragId || dragId === prompt.id) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        const rect = event.currentTarget.getBoundingClientRect();
        const position: DropPosition =
          rect.height > 0 && event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
        if (dropTarget?.targetId !== prompt.id || dropTarget.position !== position) {
          setDropTarget({ targetId: prompt.id, position });
        }
      },
      onDrop: async (event: DragEvent<HTMLDivElement>) => {
        if (!canReorder || !dragId) return;
        event.preventDefault();
        event.stopPropagation();
        const position = dropTarget?.targetId === prompt.id ? dropTarget.position : 'after';
        const ids = items.map((item) => item.id);
        const { computeDropOrder } = await import('@/lib/workbench/reorder');
        const order = computeDropOrder(ids, dragId, prompt.id, position);
        resetDrag();
        if (order) void commitReorder(order);
      },
      onDragEnd: resetDrag,
    };
  }

  function renderRow(prompt: PromptSummary) {
    return (
      <TemplateRow
        key={prompt.id}
        prompt={prompt}
        selected={selectedPromptId === prompt.id}
        canEdit={canEdit}
        tabStop={prompt.id === tabStopId}
        onSelect={onSelectPrompt}
        onKeyDown={handleRowKeyDown}
        registerRef={registerRef}
        onDuplicate={(target) => void duplicatePrompt(target)}
        drag={dragPropsFor(prompt)}
      />
    );
  }
  const loadedLabel = items.length > 0 ? `${items.length}${hasNextPage ? '+' : ''}` : '';

  return (
    <section className="workbench__column workbench__templates" aria-label="模板列表">
      <div className="column-header template-column-header">
        {searchOpen ? (
          <>
            <div className="template-search">
              <Search
                size={14}
                strokeWidth={1.5}
                aria-hidden="true"
                className="template-search__icon"
              />
              <input
                ref={inputRef}
                id="template-search-input"
                className="template-search__input"
                type="search"
                value={searchText}
                placeholder="搜索标题、描述、标签"
                aria-label="搜索模板"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => scheduleQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    if (searchText) commitQuery('');
                    else closeSearch();
                  }
                }}
              />
              {searchText ? (
                <button
                  type="button"
                  className="template-search__clear"
                  aria-label="清除搜索"
                  title="清除搜索"
                  onClick={() => {
                    commitQuery('');
                    inputRef.current?.focus();
                  }}
                >
                  <X size={13} strokeWidth={1.5} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <Tip label="关闭搜索">
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭搜索"
                onClick={closeSearch}
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </Tip>
          </>
        ) : (
          <>
            <span className="column-header__title">模板</span>
            {loadedLabel ? <span className="column-header__meta">{loadedLabel}</span> : null}
            <span className="column-header__spacer" />
            <Tip label="搜索模板（⌘K）">
              <button
                type="button"
                className="icon-btn"
                aria-label="搜索模板"
                onClick={() => {
                  setSearchOpen(true);
                  window.setTimeout(() => inputRef.current?.focus(), 0);
                }}
              >
                <Search size={15} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </Tip>
            <DropdownMenu>
              <DropdownTrigger asChild>
                <button
                  type="button"
                  className={cn('icon-btn', sort !== 'updatedAt' && 'icon-btn--active')}
                  aria-label={`排序：${sortLabel}`}
                  title={`排序：${sortLabel}`}
                >
                  <ArrowUpDown size={15} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </DropdownTrigger>
              <DropdownContent align="end">
                <DropdownLabel>排序</DropdownLabel>
                <DropdownRadioGroup
                  value={sort}
                  onValueChange={(value) => onQueryChange({ sort: value as PromptSort })}
                >
                  {SORT_OPTIONS.map((option) => (
                    <DropdownRadioItem
                      key={option.value}
                      value={option.value}
                      checked={sort === option.value}
                    >
                      {option.label}
                    </DropdownRadioItem>
                  ))}
                </DropdownRadioGroup>
              </DropdownContent>
            </DropdownMenu>
            <Tip
              label={
                scope === 'children'
                  ? '范围：当前分类及子分类（点击改为仅当前）'
                  : '范围：仅当前分类（点击改为含子分类）'
              }
            >
              <button
                type="button"
                className={cn('scope-btn', scope === 'children' && 'scope-btn--active')}
                aria-label={
                  scope === 'children'
                    ? '范围：含子分类，点击切换为仅当前分类'
                    : '范围：仅当前分类，点击切换为含子分类'
                }
                aria-pressed={scope === 'children'}
                onClick={() => onQueryChange({ scope: scope === 'children' ? 'self' : 'children' })}
              >
                {scope === 'children' ? '含子' : '仅当前'}
              </button>
            </Tip>
            {canEdit ? (
              <Tip label={categories.length === 0 ? '请先新建分类' : '新建模板'}>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="新建模板"
                  disabled={categories.length === 0}
                  onClick={() =>
                    openPromptDialog({ type: 'create', categoryId: selectedCategoryId })
                  }
                >
                  <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </Tip>
            ) : null}
          </>
        )}
      </div>

      <div className="column-body column-body--list" aria-busy={query.isFetching}>
        {query.isPending ? (
          <SkeletonRows count={8} rowClassName="skeleton-rows--row" label="正在加载模板" />
        ) : query.isError && !query.data ? (
          <ErrorPanel
            title="模板加载失败"
            message={apiErrorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        ) : items.length === 0 ? (
          q ? (
            <EmptyState
              message={`没有找到匹配「${q}」的模板。`}
              hint="搜索范围为整个工作区的标题、描述与标签。"
            >
              <button
                type="button"
                className="btn-line btn-line--sm"
                onClick={() => commitQuery('')}
              >
                清除搜索
              </button>
            </EmptyState>
          ) : categories.length === 0 ? (
            <EmptyState
              message="还没有分类，暂时不能新建模板。"
              hint="先在左侧新建一个分类，再回来添加模板。"
            />
          ) : (
            <EmptyState message="这个分类还是空的。" hint="新建一个模板，或从其他分类移一个过来。">
              {canEdit ? (
                <>
                  <button
                    type="button"
                    className="btn-line btn-line--sm"
                    onClick={() =>
                      openPromptDialog({ type: 'create', categoryId: selectedCategoryId })
                    }
                  >
                    新建模板
                  </button>
                  {selectedCategoryId ? (
                    <button
                      type="button"
                      className="btn-line btn-line--sm"
                      onClick={() => setMoveOpen(true)}
                    >
                      从其他分类移动
                    </button>
                  ) : null}
                </>
              ) : null}
            </EmptyState>
          )
        ) : (
          <>
            {query.isError ? (
              <InlineError message="模板刷新失败" onRetry={() => void query.refetch()} />
            ) : null}
            {q ? (
              <div className="template-groups" role="listbox" aria-label="搜索结果">
                {hiddenItemCount ? (
                  <p className="list-group-note">当前选中的模板不在搜索结果中，仍保留在右侧。</p>
                ) : null}
                {groups?.map((group) => (
                  <div
                    key={group.categoryId}
                    className="template-group"
                    role="group"
                    aria-label={`分类 ${group.name}`}
                  >
                    <div className="list-group-title">
                      <span>{group.name}</span>
                      <span className="list-group-title__count">{group.items.length}</span>
                    </div>
                    {group.items.map(renderRow)}
                  </div>
                ))}
              </div>
            ) : (
              <ul className="list template-list" role="listbox" aria-label="模板列表">
                {items.map((prompt) => (
                  <li key={prompt.id} role="none">
                    {renderRow(prompt)}
                  </li>
                ))}
              </ul>
            )}

            {hasNextPage ? (
              <div className="load-more-wrap">
                <button
                  type="button"
                  className="btn-line btn-line--sm"
                  onClick={() => void query.fetchNextPage()}
                  disabled={query.isFetchingNextPage}
                >
                  {query.isFetchingNextPage ? '加载中…' : '加载更多'}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>

      {moveOpen && selectedCategoryId ? (
        <MoveTemplateDialog
          workspaceId={workspaceId}
          categories={categories}
          currentCategoryId={selectedCategoryId}
          onOpenChange={(open) => {
            if (!open) setMoveOpen(false);
          }}
        />
      ) : null}
    </section>
  );
}
