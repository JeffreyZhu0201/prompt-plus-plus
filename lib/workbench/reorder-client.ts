import type { QueryClient, QueryKey } from '@tanstack/react-query';

import type { CategoryNode } from '@/lib/workbench/types';
import { queryKeys } from '@/lib/query/keys';

import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage, apiFetch } from '@/lib/api/client';
import type { PromptInfiniteData } from '@/lib/query/client';
import { invalidatePrompts } from '@/lib/query/client';
import { applyCategoryOrderToTree, applyPromptOrderToInfinite } from '@/lib/workbench/reorder';

type ReorderPromptsParams = {
  queryClient: QueryClient;
  workspaceId: string;
  categoryId: string;
  listKey: QueryKey;
  orderedIds: string[];
};

/**
 * 模板手动排序的乐观更新 + 批量 reorder 请求 + 失败回滚（2026-12-22）：
 * 动态 chunk 加载，避免把这段逻辑放进工作台首屏 JS。
 */
export async function reorderPromptsWithFeedback({
  queryClient,
  workspaceId,
  categoryId,
  listKey,
  orderedIds,
}: ReorderPromptsParams): Promise<void> {
  await queryClient.cancelQueries({ queryKey: listKey });
  const previous = queryClient.getQueryData(listKey);
  if (previous) {
    queryClient.setQueryData(
      listKey,
      applyPromptOrderToInfinite(previous as PromptInfiniteData, orderedIds),
    );
  }
  try {
    await apiFetch<{ items: Array<{ id: string; sortOrder: number }> }>('/api/v1/prompts/reorder', {
      method: 'POST',
      body: JSON.stringify({ workspaceId, categoryId, orderedIds }),
    });
  } catch (error) {
    if (previous) queryClient.setQueryData(listKey, previous);
    pushToast(apiErrorMessage(error), 'error');
  } finally {
    void invalidatePrompts(queryClient, workspaceId);
  }
}

type ReorderCategoriesParams = {
  queryClient: QueryClient;
  workspaceId: string;
  parentId: string | null;
  orderedIds: string[];
};

/** 分类同父级批量重排：乐观更新分类树缓存，失败回滚并失效重取。 */
export async function reorderCategoriesWithFeedback({
  queryClient,
  workspaceId,
  parentId,
  orderedIds,
}: ReorderCategoriesParams): Promise<void> {
  const key = queryKeys.categories(workspaceId);
  await queryClient.cancelQueries({ queryKey: key });
  const previous = queryClient.getQueryData<CategoryNode[]>(key);
  if (previous) {
    queryClient.setQueryData<CategoryNode[]>(
      key,
      applyCategoryOrderToTree(previous, parentId, orderedIds),
    );
  }
  try {
    await apiFetch<{ items: Array<{ id: string; sortOrder: number }> }>(
      '/api/v1/categories/reorder',
      {
        method: 'POST',
        body: JSON.stringify({ workspaceId, parentId, orderedIds }),
      },
    );
  } catch (error) {
    if (previous) queryClient.setQueryData(key, previous);
    pushToast(apiErrorMessage(error), 'error');
  } finally {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}
