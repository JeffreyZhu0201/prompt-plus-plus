import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import {
  ApiClientError,
  apiErrorMessage,
  apiFieldErrors,
  buildPromptListQuery,
} from '@/lib/api/client';
import {
  patchCachedPrompt,
  promptQueryOptions,
  promptsInfiniteQueryOptions,
  removeCachedPrompt,
  type PromptInfiniteData,
} from '@/lib/query/client';
import {
  formatAbsoluteTime,
  formatCount,
  formatRelativeTime,
  initials,
  textLength,
} from '@/lib/workbench/format';
import { queryKeys } from '@/lib/query/keys';
import type { PromptDetail, PromptListResponse, PromptSummary } from '@/lib/workbench/types';

function summary(id: string, title: string): PromptSummary {
  return {
    id,
    categoryId: 'cat',
    title,
    description: '',
    tags: [],
    status: 'active',
    rev: 1,
    lastVersionNo: 0,
    copyCount: 0,
    lastCopiedAt: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
  };
}

describe('friendly API error mapping', () => {
  it('maps known error codes to Chinese messages', () => {
    expect(apiErrorMessage(new ApiClientError(409, 'CATEGORY_NAME_TAKEN', ''))).toBe(
      '同级已存在同名分类',
    );
    expect(apiErrorMessage(new ApiClientError(409, 'REV_CONFLICT', ''))).toContain(
      '模板已在其他位置更新',
    );
    expect(apiErrorMessage(new ApiClientError(404, 'NOT_FOUND', ''))).toBe('内容不存在或已删除');
    expect(apiErrorMessage(new ApiClientError(401, 'UNAUTHENTICATED', ''))).toContain('登录已过期');
  });

  it('prefers field message for VALIDATION_FAILED and server message for limits', () => {
    const validation = new ApiClientError(400, 'VALIDATION_FAILED', '请求参数有误', {
      fields: { title: '标题不能为空' },
    });
    expect(apiErrorMessage(validation)).toBe('标题不能为空');

    const limit = new ApiClientError(413, 'LIMIT_EXCEEDED', '分类层级最多 3 级');
    expect(apiErrorMessage(limit)).toBe('分类层级最多 3 级');
  });

  it('includes retry seconds for rate limiting and handles unknown errors', () => {
    expect(
      apiErrorMessage(new ApiClientError(429, 'RATE_LIMITED', '', { retryAfterSeconds: 12 })),
    ).toBe('操作过于频繁，请 12 秒后重试');
    expect(apiErrorMessage(new Error('boom'))).toBe('操作失败，请稍后重试');
    expect(apiErrorMessage(new ApiClientError(0, 'NETWORK_ERROR', ''))).toBe(
      '网络异常，请检查连接后重试',
    );
  });

  it('normalises field errors to first path segment', () => {
    const error = new ApiClientError(400, 'VALIDATION_FAILED', '', {
      fields: { 'blocks.0.key': 'key 无效', title: '标题不能为空' },
    });
    expect(apiFieldErrors(error)).toEqual({ blocks: 'key 无效', title: '标题不能为空' });
    expect(apiFieldErrors(new Error('x'))).toEqual({});
  });
});

describe('prompt list query builder', () => {
  const base = {
    workspaceId: 'ws1',
    categoryId: 'cat1',
    q: '',
    sort: 'updatedAt' as const,
    includeChildren: true,
  };

  it('filters by category and scope when not searching', () => {
    const query = new URLSearchParams(buildPromptListQuery(base, 'cursor1'));
    expect(query.get('workspaceId')).toBe('ws1');
    expect(query.get('categoryId')).toBe('cat1');
    expect(query.get('includeChildren')).toBe('true');
    expect(query.get('sort')).toBe('updatedAt');
    expect(query.get('order')).toBe('desc');
    expect(query.get('limit')).toBe('20');
    expect(query.get('cursor')).toBe('cursor1');
  });

  it('searches workspace-wide when q is present', () => {
    const query = new URLSearchParams(
      buildPromptListQuery({ ...base, q: '周报', sort: 'title', includeChildren: false }, null),
    );
    expect(query.get('q')).toBe('周报');
    expect(query.get('categoryId')).toBeNull();
    expect(query.get('includeChildren')).toBeNull();
    expect(query.get('order')).toBe('asc');
  });
});

describe('relative date formatting', () => {
  const now = new Date(2026, 11, 21, 15, 30, 0).getTime();

  it('formats sub-minute, minutes, today, yesterday, this year and older', () => {
    expect(formatRelativeTime(new Date(now - 20_000).toISOString(), now)).toBe('刚刚');
    expect(formatRelativeTime(new Date(now - 5 * 60_000).toISOString(), now)).toBe('5 分钟前');
    expect(formatRelativeTime(new Date(2026, 11, 21, 9, 5).toISOString(), now)).toBe('今天 09:05');
    expect(formatRelativeTime(new Date(2026, 11, 20, 18, 0).toISOString(), now)).toBe('昨天 18:00');
    expect(formatRelativeTime(new Date(2026, 11, 15, 12, 0).toISOString(), now)).toBe('12-15');
    expect(formatRelativeTime(new Date(2025, 11, 15, 12, 0).toISOString(), now)).toBe('2025-12-15');
    expect(formatRelativeTime(null, now)).toBe('—');
    expect(formatRelativeTime('not-a-date', now)).toBe('—');
  });

  it('formats absolute time and small helpers', () => {
    expect(formatAbsoluteTime(new Date(2026, 0, 2, 3, 4).toISOString())).toBe('2026-01-02 03:04');
    expect(formatAbsoluteTime(undefined)).toBe('未知时间');
    expect(initials(' zhuzy ')).toBe('Z');
    expect(initials('林')).toBe('林');
    expect(initials('')).toBe('P');
    expect(textLength('你好😀')).toBe(3);
    expect(formatCount(12000)).toBe('1.2 万');
  });
});

describe('optimistic prompt cache helpers', () => {
  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const params = {
      workspaceId: 'ws1',
      categoryId: 'cat',
      q: '',
      sort: 'updatedAt' as const,
      includeChildren: true,
    };
    const page: PromptListResponse = {
      items: [summary('p1', '旧标题'), summary('p2', '另一个')],
      nextCursor: null,
    };
    const data: PromptInfiniteData = { pages: [page], pageParams: [null] };
    const detail: PromptDetail = {
      ...summary('p1', '旧标题'),
      blocks: [{ type: 'text', text: '你好' }],
      rawTemplate: '你好',
      versionCounter: 0,
    };
    client.setQueryData(queryKeys.prompts(params), data);
    client.setQueryData(promptQueryOptions('p1').queryKey, detail);
    return { client, params, data, detail };
  }

  it('patches list and detail, and rollback restores both', () => {
    const { client, params, data, detail } = setup();
    const rollback = patchCachedPrompt(client, 'ws1', 'p1', { title: '新标题', rev: 2 });
    expect((client.getQueryData(promptQueryOptions('p1').queryKey) as PromptDetail).title).toBe(
      '新标题',
    );
    const patched = client.getQueryData<PromptInfiniteData>(queryKeys.prompts(params))!;
    expect(patched.pages[0].items[0]).toMatchObject({ title: '新标题', rev: 2 });
    expect(patched.pages[0].items[1].title).toBe('另一个');

    rollback();
    expect(client.getQueryData(promptQueryOptions('p1').queryKey)).toEqual(detail);
    expect(client.getQueryData(queryKeys.prompts(params))).toEqual(data);
  });

  it('removes prompt from detail and lists, and rollback restores', () => {
    const { client, params, data, detail } = setup();
    const rollback = removeCachedPrompt(client, 'ws1', 'p1');
    expect(client.getQueryData(promptQueryOptions('p1').queryKey)).toBeUndefined();
    const remaining = client.getQueryData<PromptInfiniteData>(queryKeys.prompts(params))!;
    expect(remaining.pages[0].items.map((item) => item.id)).toEqual(['p2']);

    rollback();
    expect(client.getQueryData(promptQueryOptions('p1').queryKey)).toEqual(detail);
    expect(client.getQueryData(queryKeys.prompts(params))).toEqual(data);
  });

  it('builds stable infinite query keys', () => {
    const options = promptsInfiniteQueryOptions({
      workspaceId: 'ws1',
      categoryId: 'cat',
      q: '',
      sort: 'updatedAt',
      includeChildren: true,
    });
    expect(options.queryKey).toEqual(
      queryKeys.prompts({
        workspaceId: 'ws1',
        categoryId: 'cat',
        q: '',
        sort: 'updatedAt',
        includeChildren: true,
      }),
    );
    expect(options.initialPageParam).toBeNull();
    expect(options.getNextPageParam?.({ items: [], nextCursor: 'abc' }, [], null, [])).toBe('abc');
    expect(
      options.getNextPageParam?.({ items: [], nextCursor: null }, [], null, []),
    ).toBeUndefined();
  });
});
