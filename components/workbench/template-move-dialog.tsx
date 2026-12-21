'use client';

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';

import { Dialog, DialogContent } from '@/components/ui/dialog';
import { EmptyState, ErrorPanel, SkeletonRows } from '@/components/ui/feedback';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage, apiFetch } from '@/lib/api/client';
import {
  invalidateCategories,
  invalidatePrompt,
  invalidatePrompts,
  promptsInfiniteQueryOptions,
} from '@/lib/query/client';
import { categoryIndex } from '@/lib/workbench/category-tree';
import type { CategoryNode, PromptDetail, PromptSummary } from '@/lib/workbench/types';

type MoveTemplateDialogProps = {
  workspaceId: string;
  categories: CategoryNode[];
  currentCategoryId: string | null;
  onOpenChange: (open: boolean) => void;
};

/** 空分类的「从其他分类移动」入口（PLAN §3.6）。 */
export function MoveTemplateDialog({
  workspaceId,
  categories,
  currentCategoryId,
  onOpenChange,
}: MoveTemplateDialogProps) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const index = categoryIndex(categories);

  const query = useInfiniteQuery(
    promptsInfiniteQueryOptions({
      workspaceId,
      categoryId: null,
      q: '',
      sort: 'updatedAt',
      includeChildren: false,
    }),
  );

  const candidates: PromptSummary[] =
    query.data?.pages
      .flatMap((page) => page.items)
      .filter((item) => item.categoryId !== currentCategoryId) ?? [];

  const mutation = useMutation({
    mutationFn: (prompt: PromptSummary) =>
      apiFetch<{ prompt: PromptDetail }>(`/api/v1/prompts/${prompt.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ rev: prompt.rev, categoryId: currentCategoryId }),
      }),
    onSuccess: async (_data, prompt) => {
      setFormError(null);
      const targetName = currentCategoryId
        ? (index.get(currentCategoryId)?.node.name ?? '当前分类')
        : '当前分类';
      await Promise.all([
        invalidatePrompts(queryClient, workspaceId),
        invalidateCategories(queryClient, workspaceId),
        invalidatePrompt(queryClient, prompt.id),
      ]);
      pushToast(`已将「${prompt.title}」移动到「${targetName}」`, 'success');
      onOpenChange(false);
    },
    onError: (error) => {
      const message = apiErrorMessage(error);
      setFormError(message);
      pushToast(message, 'error');
    },
  });

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        title="从其他分类移动"
        description="选择要移到当前分类的模板；原分类计数会同步更新。"
      >
        {query.isPending ? (
          <SkeletonRows count={4} rowClassName="skeleton-rows--tree" label="正在加载模板" />
        ) : query.isError && !query.data ? (
          <ErrorPanel
            title="模板加载失败"
            message={apiErrorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        ) : candidates.length === 0 ? (
          <EmptyState message="其他分类里还没有可移动的模板。" hint="也可以直接新建一个模板。" />
        ) : (
          <ul className="move-list">
            {candidates.map((prompt) => {
              const categoryName = index.get(prompt.categoryId)?.node.name ?? '未分类';
              return (
                <li key={prompt.id}>
                  <button
                    type="button"
                    className="move-option"
                    disabled={mutation.isPending || !currentCategoryId}
                    onClick={() => mutation.mutate(prompt)}
                  >
                    <span className="move-option__body">
                      <span className="move-option__title">{prompt.title}</span>
                      <span className="move-option__meta">来自「{categoryName}」</span>
                    </span>
                    <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {query.hasNextPage ? (
          <button
            type="button"
            className="btn-line btn-line--sm move-more"
            onClick={() => void query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
          >
            {query.isFetchingNextPage ? '加载中…' : '加载更多'}
          </button>
        ) : null}
        {formError ? (
          <p className="form__error" role="alert">
            {formError}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
