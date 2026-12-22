import type { QueryClient } from '@tanstack/react-query';

import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage } from '@/lib/api/client';
import {
  invalidateCategories,
  invalidatePrompts,
  promptQueryOptions,
  versionsQueryOptions,
} from '@/lib/query/client';
import { duplicatePromptRemote } from '@/lib/workbench/copy-client';

/** 模板行「复制模板」：调用 duplicate 接口、写入缓存、失效列表/分类并选中新模板。 */
export async function duplicatePromptWithFeedback(
  queryClient: QueryClient,
  workspaceId: string,
  promptId: string,
  onSelectPrompt: (promptId: string) => void,
): Promise<void> {
  try {
    const created = await duplicatePromptRemote(promptId, {});
    queryClient.setQueryData(promptQueryOptions(created.id).queryKey, created);
    queryClient.setQueryData(versionsQueryOptions(created.id).queryKey, {
      items: [],
      nextCursor: null,
    });
    queryClient.removeQueries({ queryKey: ['version', created.id] });
    pushToast(`已复制为「${created.title}」`, 'success');
    void invalidatePrompts(queryClient, workspaceId);
    void invalidateCategories(queryClient, workspaceId);
    onSelectPrompt(created.id);
  } catch (error) {
    pushToast(apiErrorMessage(error), 'error');
  }
}
