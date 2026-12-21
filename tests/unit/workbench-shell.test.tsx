// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkbenchShell } from '@/components/workbench/workbench-shell';
import {
  categoriesQueryOptions,
  makeQueryClient,
  meQueryOptions,
  promptQueryOptions,
  promptsInfiniteQueryOptions,
  versionsQueryOptions,
} from '@/lib/query/client';
import type { CategoryNode, MeResponse, PromptDetail, PromptSummary } from '@/lib/workbench/types';

const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/w/ws-demo',
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function category(id: string, name: string, depth: number, parentId: string | null): CategoryNode {
  return {
    id,
    parentId,
    name,
    path: name,
    depth,
    sortOrder: 0,
    templateCount: 0,
    children: [],
  };
}

function summary(id: string, categoryId: string, title: string): PromptSummary {
  return {
    id,
    categoryId,
    title,
    description: `${title}的描述`,
    tags: ['周报'],
    status: 'active',
    rev: 1,
    lastVersionNo: 0,
    copyCount: 2,
    lastCopiedAt: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: new Date(Date.now() - 60_000).toISOString(),
  };
}

describe('WorkbenchShell data flow', () => {
  beforeEach(() => {
    replaceMock.mockReset();
    cleanup();
    window.localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders hydrated data and switches category via URL state + refetch', async () => {
    const catA = category('catA', '我的模板', 0, null);
    const catW = category('catW', '写作', 0, null);
    const p1 = summary('p1', 'catA', '周报生成');
    const p2 = summary('p2', 'catA', '会议纪要');
    const pW = summary('pW', 'catW', '商品文案');
    const detailP1: PromptDetail = {
      ...p1,
      blocks: [
        { id: 't1', type: 'text', text: '请为 ' },
        {
          id: 'b1',
          type: 'blank',
          key: 'product',
          label: '产品名称',
          input: 'short',
          required: true,
        },
      ],
      rawTemplate: '请为 {{product}}',
      versionCounter: 0,
    };
    const detailPW: PromptDetail = {
      ...pW,
      blocks: [{ id: 't1', type: 'text', text: '写一段商品文案。' }],
      rawTemplate: '写一段商品文案。',
      versionCounter: 0,
    };
    const me: MeResponse = {
      user: {
        id: 'u1',
        email: 'jia@example.com',
        name: '甲',
        avatarColor: 'sage',
        locale: 'zh-CN',
        theme: 'system',
        bodySize: 14,
        status: 'active',
        lastLoginAt: null,
        createdAt: null,
        updatedAt: null,
      },
      workspaces: [{ id: 'ws1', name: '甲的空间', slug: 'ws-demo', role: 'owner' }],
      preferences: { theme: 'system', bodySize: 14 },
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const json = (data: unknown) =>
        new Response(JSON.stringify(data), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      if (url.startsWith('/api/v1/prompts/pW/versions')) {
        return json({ items: [], nextCursor: null });
      }
      if (url.startsWith('/api/v1/prompts/pW')) return json({ prompt: detailPW });
      if (url.startsWith('/api/v1/prompts?')) return json({ items: [pW], nextCursor: null });
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: '资源不存在' } }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = makeQueryClient();
    const initialParams = {
      workspaceId: 'ws1',
      categoryId: 'catA',
      q: '',
      sort: 'updatedAt' as const,
      includeChildren: true,
    };
    client.setQueryData(meQueryOptions().queryKey, me);
    client.setQueryData(categoriesQueryOptions('ws1').queryKey, [catA, catW]);
    client.setQueryData(promptsInfiniteQueryOptions(initialParams).queryKey, {
      pages: [{ items: [p1, p2], nextCursor: null }],
      pageParams: [null],
    });
    client.setQueryData(promptQueryOptions('p1').queryKey, detailP1);
    client.setQueryData(versionsQueryOptions('p1').queryKey, {
      items: [],
      nextCursor: null,
    });

    render(
      <QueryClientProvider client={client}>
        <WorkbenchShell
          workspace={{ id: 'ws1', name: '甲的空间', slug: 'ws-demo' }}
          role="owner"
          userId="u1"
          defaultCategoryId="catA"
          initialQueryString="c=catA&p=p1"
          initialNotice={null}
        />
      </QueryClientProvider>,
    );

    expect(screen.getAllByText('我的模板').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('写作').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('会议纪要')).toBeTruthy();
    expect(screen.getAllByText('周报生成').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('请为')).toBeTruthy();
    expect(screen.getByLabelText('产品名称 *')).toBeTruthy();
    expect(screen.getByText('latest')).toBeTruthy();
    expect(screen.getByText('复制后会在这里留下第一条快照。')).toBeTruthy();
    expect(screen.getByRole('main', { name: 'Prompt++ 工作台' })).toBeTruthy();
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('link', { name: '跳到编辑区' })).toBeTruthy();

    fireEvent.click(screen.getAllByText('写作')[0]);

    expect(replaceMock).toHaveBeenCalledWith('/w/ws-demo?c=catW', { scroll: false });
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/w/ws-demo?c=catW&p=pW', { scroll: false });
    });
    await waitFor(() => {
      expect(screen.getAllByText('商品文案').length).toBeGreaterThanOrEqual(1);
    });
    expect(await screen.findByText('写一段商品文案。')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('categoryId=catW'),
      expect.anything(),
    );

    window.localStorage.setItem('pp:theme', 'dark');
    expect(window.localStorage.getItem('pp:theme')).toBe('dark');
  });
});
