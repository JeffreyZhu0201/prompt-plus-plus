import type { PromptListParams } from '@/lib/api/client';

/**
 * TanStack Query keys（PLAN §6.4 约定的形状）：
 * `['me']`、`['categories', workspaceId]`、`['prompts', workspaceId, categoryId, { q, sort, includeChildren }]`、
 * `['prompt', promptId]`、`['versions', promptId]`。
 */
export const queryKeys = {
  me: () => ['me'] as const,
  categories: (workspaceId: string) => ['categories', workspaceId] as const,
  prompts: (params: PromptListParams) =>
    [
      'prompts',
      params.workspaceId,
      params.q ? 'search' : (params.categoryId ?? 'all'),
      // 对象字面量顺序固定，保证序列化稳定
      { q: params.q, sort: params.sort, includeChildren: params.includeChildren },
    ] as const,
  promptsRoot: (workspaceId: string) => ['prompts', workspaceId] as const,
  prompt: (promptId: string) => ['prompt', promptId] as const,
  versions: (promptId: string) => ['versions', promptId] as const,
  version: (promptId: string, versionId: string) => ['version', promptId, versionId] as const,
};

export function isPromptListKey(key: readonly unknown[], workspaceId?: string): boolean {
  if (key[0] !== 'prompts') return false;
  return workspaceId === undefined ? true : key[1] === workspaceId;
}
