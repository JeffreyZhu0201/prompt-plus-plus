import {
  QueryClient,
  infiniteQueryOptions,
  queryOptions,
  type InfiniteData,
  type QueryKey,
} from '@tanstack/react-query';

import {
  ApiClientError,
  apiFetch,
  buildPromptListQuery,
  type PromptListParams,
} from '@/lib/api/client';
import { queryKeys } from '@/lib/query/keys';
import type {
  CategoryNode,
  MeResponse,
  PromptDetail,
  PromptListResponse,
  PromptSummary,
  VersionDetail,
  VersionListResponse,
} from '@/lib/workbench/types';

/**
 * Query 函数、默认选项与乐观更新辅助（PLAN §6.4）。
 * 服务端只使用 key / setQueryData / dehydrate；查询函数只在浏览器执行。
 */

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (error instanceof ApiClientError && error.status >= 400 && error.status < 500) {
            return false;
          }
          return failureCount < 1;
        },
      },
      mutations: { retry: false },
    },
  });
}

export async function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/api/v1/me');
}

export async function fetchCategories(workspaceId: string): Promise<CategoryNode[]> {
  const payload = await apiFetch<{ tree: CategoryNode[] }>(
    `/api/v1/categories?workspaceId=${encodeURIComponent(workspaceId)}`,
  );
  return payload.tree;
}

export async function fetchPromptsPage(
  params: PromptListParams,
  cursor: string | null,
): Promise<PromptListResponse> {
  const query = buildPromptListQuery(params, cursor);
  return apiFetch<PromptListResponse>(`/api/v1/prompts?${query}`);
}

export async function fetchPrompt(promptId: string): Promise<PromptDetail> {
  const payload = await apiFetch<{ prompt: PromptDetail }>(
    `/api/v1/prompts/${encodeURIComponent(promptId)}`,
  );
  return payload.prompt;
}

export async function fetchVersions(promptId: string): Promise<VersionListResponse> {
  return apiFetch<VersionListResponse>(
    `/api/v1/prompts/${encodeURIComponent(promptId)}/versions?limit=50`,
  );
}

export async function fetchVersionDetail(
  promptId: string,
  versionId: string,
): Promise<VersionDetail> {
  const payload = await apiFetch<{ version: VersionDetail }>(
    `/api/v1/prompts/${encodeURIComponent(promptId)}/versions/${encodeURIComponent(versionId)}`,
  );
  return payload.version;
}

export function meQueryOptions() {
  return queryOptions<MeResponse>({
    queryKey: queryKeys.me(),
    queryFn: fetchMe,
    staleTime: 60_000,
  });
}

export function categoriesQueryOptions(workspaceId: string) {
  return queryOptions<CategoryNode[]>({
    queryKey: queryKeys.categories(workspaceId),
    queryFn: () => fetchCategories(workspaceId),
  });
}

export function promptsInfiniteQueryOptions(params: PromptListParams) {
  return infiniteQueryOptions<
    PromptListResponse,
    Error,
    InfiniteData<PromptListResponse, string | null>,
    QueryKey,
    string | null
  >({
    queryKey: queryKeys.prompts(params),
    queryFn: ({ pageParam }) => fetchPromptsPage(params, pageParam),
    initialPageParam: null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 15_000,
  });
}

export function promptQueryOptions(promptId: string) {
  return queryOptions<PromptDetail>({
    queryKey: queryKeys.prompt(promptId),
    queryFn: () => fetchPrompt(promptId),
  });
}

export function versionsQueryOptions(promptId: string) {
  return queryOptions<VersionListResponse>({
    queryKey: queryKeys.versions(promptId),
    queryFn: () => fetchVersions(promptId),
  });
}

/** 版本只读快照（预览）：只读 GET，不写模板、不写 CopyEvent。 */
export function versionDetailQueryOptions(promptId: string, versionId: string) {
  return queryOptions<VersionDetail>({
    queryKey: queryKeys.version(promptId, versionId),
    queryFn: () => fetchVersionDetail(promptId, versionId),
    staleTime: 60_000,
  });
}

export type PromptInfiniteData = InfiniteData<PromptListResponse, string | null>;

/* ------------------------------------------------------------------
 * 乐观更新辅助：直接修改 Query Cache，并返回可回滚的快照函数。
 * ------------------------------------------------------------------ */

type CacheSnapshot = Array<{ key: QueryKey; data: unknown }>;

function restoreSnapshot(client: QueryClient, snapshot: CacheSnapshot): void {
  for (const entry of snapshot) client.setQueryData(entry.key, entry.data);
}

function promptListQueries(client: QueryClient, workspaceId: string) {
  return client
    .getQueryCache()
    .findAll({ queryKey: ['prompts', workspaceId] })
    .filter((query) => query.queryKey[0] === 'prompts' && query.queryKey[1] === workspaceId);
}

/** 乐观更新模板摘要（列表 + 详情）；返回回滚函数。 */
export function patchCachedPrompt(
  client: QueryClient,
  workspaceId: string,
  promptId: string,
  patch: Partial<PromptSummary>,
): () => void {
  const snapshot: CacheSnapshot = [];

  const detailKey = queryKeys.prompt(promptId);
  const detail = client.getQueryData<PromptDetail>(detailKey);
  if (detail) {
    snapshot.push({ key: detailKey, data: detail });
    client.setQueryData<PromptDetail>(detailKey, { ...detail, ...patch });
  }

  for (const query of promptListQueries(client, workspaceId)) {
    const data = query.state.data as PromptInfiniteData | undefined;
    if (!data) continue;
    snapshot.push({ key: query.queryKey, data });
    client.setQueryData<PromptInfiniteData>(query.queryKey, {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => (item.id === promptId ? { ...item, ...patch } : item)),
      })),
    });
  }

  return () => restoreSnapshot(client, snapshot);
}

/** 乐观移除模板（删除）；返回回滚函数。默认同时移除详情缓存。 */
export function removeCachedPrompt(
  client: QueryClient,
  workspaceId: string,
  promptId: string,
  options: { includeDetail?: boolean } = {},
): () => void {
  const snapshot: CacheSnapshot = [];
  const includeDetail = options.includeDetail ?? true;

  if (includeDetail) {
    const detailKey = queryKeys.prompt(promptId);
    const detail = client.getQueryData<PromptDetail>(detailKey);
    if (detail) {
      snapshot.push({ key: detailKey, data: detail });
      client.removeQueries({ queryKey: detailKey, exact: true });
    }
  }

  for (const query of promptListQueries(client, workspaceId)) {
    const data = query.state.data as PromptInfiniteData | undefined;
    if (!data) continue;
    snapshot.push({ key: query.queryKey, data });
    client.setQueryData<PromptInfiniteData>(query.queryKey, {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        items: page.items.filter((item) => item.id !== promptId),
      })),
    });
  }

  return () => {
    for (const entry of snapshot) {
      if (entry.key[0] === 'prompt') client.setQueryData(entry.key, entry.data);
      else client.setQueryData(entry.key, entry.data);
    }
  };
}

export function invalidateCategories(client: QueryClient, workspaceId: string): Promise<void> {
  return client.invalidateQueries({ queryKey: queryKeys.categories(workspaceId) });
}

export function invalidatePrompts(client: QueryClient, workspaceId: string): Promise<void> {
  return client.invalidateQueries({ queryKey: queryKeys.promptsRoot(workspaceId) });
}

export function invalidatePrompt(client: QueryClient, promptId: string): Promise<void> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.prompt(promptId), exact: true }),
    client.invalidateQueries({ queryKey: queryKeys.versions(promptId), exact: true }),
  ]).then(() => undefined);
}
