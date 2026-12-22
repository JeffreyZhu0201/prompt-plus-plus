// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EditorBody } from '@/components/workbench/editor-body';
import { VersionPane } from '@/components/workbench/version-pane';
import { VersionPreview } from '@/components/workbench/version-preview';
import { contentHash } from '@/lib/prompt/hash';
import {
  promptQueryOptions,
  versionDetailQueryOptions,
  versionsQueryOptions,
} from '@/lib/query/client';
import type {
  PromptDetail,
  PromptSummary,
  VersionDetail,
  VersionListResponse,
  VersionSummary,
} from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

function summary(overrides: Partial<PromptSummary> = {}): PromptSummary {
  return {
    id: 'p1',
    categoryId: 'c1',
    title: '商品文案',
    description: '描述',
    tags: ['写作'],
    status: 'active',
    sortOrder: 100,
    rev: 3,
    lastVersionNo: 1,
    copyCount: 0,
    lastCopiedAt: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

function detail(overrides: Partial<PromptDetail> = {}): PromptDetail {
  return {
    ...summary(),
    blocks: [
      { id: 't1', type: 'text', text: '旧版 ' },
      {
        id: 'b1',
        type: 'blank',
        key: 'product',
        label: '产品名称',
        input: 'short',
        required: true,
      },
      { id: 't2', type: 'text', text: ' 文案' },
    ],
    rawTemplate: '旧版 {{product}} 文案',
    versionCounter: 1,
    ...overrides,
  };
}

function versionSummary(overrides: Partial<VersionSummary> = {}): VersionSummary {
  return {
    id: 'v1',
    templateId: 'p1',
    versionNo: 1,
    charCount: 12,
    useCount: 0,
    rev: 1,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: null,
    createdBy: 'u1',
    ...overrides,
  };
}

function versionDetail(overrides: Partial<VersionDetail> = {}): VersionDetail {
  const values = overrides.values ?? { product: '旧产品' };
  const blocks = overrides.blocks ?? detail().blocks;
  const compiledText = overrides.compiledText ?? '旧版 旧产品 文案';
  return {
    ...versionSummary({ charCount: Array.from(compiledText).length }),
    blocks,
    values,
    compiledText,
    contentHash: contentHash(compiledText),
    source: 'copy',
    ...overrides,
  };
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  cleanup();
  window.localStorage.clear();
  useWorkbenchStore.setState({
    collapsed: {},
    promptDialog: null,
    mobilePanel: null,
    versionDrawerOpen: false,
    drafts: {},
    draftLoaded: {},
    highlightVersion: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('VersionPane 悬停预览（需求 8）', () => {
  it('延迟 350ms 后 GET 快照详情并显示纯文字浮层；不抢焦点、不写请求；Esc 关闭', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    client.setQueryData(promptQueryOptions('p1').queryKey, detail());
    client.setQueryData(versionsQueryOptions('p1').queryKey, {
      items: [versionSummary()],
      nextCursor: null,
    } satisfies VersionListResponse);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/prompts/p1/versions/v1' && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ version: versionDetail() });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <QueryClientProvider client={client}>
        <VersionPane promptId="p1" canEdit />
      </QueryClientProvider>,
    );
    const row = await screen.findByRole('button', { name: '查看 V1 快照' });
    await waitFor(() => expect(document.querySelector('[data-version-hover-layer]')).toBeTruthy());
    const activeBefore = document.activeElement;

    fireEvent.mouseOver(row);
    // 延迟触发：立刻不请求
    expect(fetchMock).not.toHaveBeenCalled();
    const previewText = await screen.findByText('旧版 旧产品 文案', {}, { timeout: 1500 });
    expect(previewText.closest('.version-hover-preview')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const method = fetchMock.mock.calls[0][1]?.method ?? 'GET';
    expect(method).toBe('GET');
    expect(document.activeElement).toBe(activeBefore);
    expect(row.contains(document.activeElement)).toBe(false);

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('旧版 旧产品 文案')).toBeNull());
    // 未产生任何写请求
    for (const call of fetchMock.mock.calls) {
      expect(call[1]?.method ?? 'GET').toBe('GET');
    }
  });
});

describe('VersionPreview 编辑快照（需求 9）', () => {
  function renderPreview(canEdit = true) {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Infinity },
        mutations: { retry: false },
      },
    });
    client.setQueryData(versionDetailQueryOptions('p1', 'v1').queryKey, versionDetail());
    const onExit = vi.fn();
    render(
      <QueryClientProvider client={client}>
        <VersionPreview prompt={detail()} versionId="v1" canEdit={canEdit} onExit={onExit} />
      </QueryClientProvider>,
    );
    return { client, onExit };
  }

  it('只读态提供复制与「编辑快照」；编辑后保存 PATCH /versions/:id 并刷新缓存', async () => {
    installClipboard();
    const { client } = renderPreview();
    expect(screen.getByRole('button', { name: '复制此快照文本' })).toBeTruthy();
    const editButton = screen.getByRole('button', { name: '编辑快照' });

    fireEvent.click(editButton);
    expect(screen.getByRole('button', { name: '取消编辑' })).toBeTruthy();
    const saveButton = screen.getByRole('button', { name: '保存快照' }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    expect(screen.getByTestId('inline-editor')).toBeTruthy();

    // 就地编辑固定文字
    fireEvent.click(screen.getByRole('button', { name: /编辑固定文字：旧版/ }));
    const textEditor = screen.getByLabelText('编辑固定文字') as HTMLTextAreaElement;
    fireEvent.change(textEditor, { target: { value: '新版 ' } });
    fireEvent.keyDown(textEditor, { key: 'Enter' });

    // 编辑空位值
    const productInput = screen.getByLabelText('产品名称') as HTMLTextAreaElement;
    fireEvent.change(productInput, { target: { value: '新产品' } });
    expect(saveButton.disabled).toBe(false);

    let patchedBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/prompts/p1/versions/v1' && init?.method === 'PATCH') {
        patchedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        const blocks = patchedBody.blocks as PromptDetail['blocks'];
        const values = patchedBody.values as Record<string, string>;
        return jsonResponse({
          version: versionDetail({
            rev: 2,
            blocks,
            values,
            compiledText: '新版 新产品 文案',
            charCount: Array.from('新版 新产品 文案').length,
            contentHash: contentHash('新版 新产品 文案'),
            updatedAt: '2026-12-22T10:00:00.000Z',
          }),
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    fireEvent.click(saveButton);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(patchedBody).toMatchObject({ rev: 1, values: { product: '新产品' } });
    expect((patchedBody!.blocks as Array<Record<string, unknown>>)[0]).toMatchObject({
      type: 'text',
      text: '新版 ',
    });

    await waitFor(() => expect(screen.getByRole('button', { name: '编辑快照' })).toBeTruthy());
    // 回到只读态并显示更新后的内容
    const readOnly = document.querySelector('.preview-doc') as HTMLElement;
    expect(readOnly.textContent).toContain('新版');
    expect(readOnly.textContent).toContain('新产品');
    const cached = client.getQueryData<VersionDetail>(
      versionDetailQueryOptions('p1', 'v1').queryKey,
    );
    expect(cached).toMatchObject({ rev: 2, compiledText: '新版 新产品 文案' });
  });

  it('取消/离开且有未保存修改时弹出确认；可继续编辑或放弃', async () => {
    const { onExit } = renderPreview();
    fireEvent.click(screen.getByRole('button', { name: '编辑快照' }));
    fireEvent.change(screen.getByLabelText('产品名称'), { target: { value: '改动' } });

    fireEvent.click(screen.getByRole('button', { name: '取消编辑' }));
    expect(await screen.findByText('放弃未保存的快照修改？')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    await waitFor(() => expect(screen.queryByText('放弃未保存的快照修改？')).toBeNull());
    expect((screen.getByLabelText('产品名称') as HTMLTextAreaElement).value).toBe('改动');

    // Esc 同样进入确认（不直接退出预览）
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByText('放弃未保存的快照修改？')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    await waitFor(() => expect(screen.queryByText('放弃未保存的快照修改？')).toBeNull());
    expect(onExit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '返回 latest' }));
    expect(await screen.findByText('放弃未保存的快照修改？')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  });

  it('无编辑权限（viewer）不显示编辑快照按钮，仅可复制', () => {
    renderPreview(false);
    expect(screen.queryByRole('button', { name: '编辑快照' })).toBeNull();
    expect(screen.getByRole('button', { name: '复制此快照文本' })).toBeTruthy();
  });
});

describe('栏目按钮迁移（需求 10）', () => {
  it('第 3 列标题区不再出现「编辑信息」「删除」按钮', () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    client.setQueryData(promptQueryOptions('p1').queryKey, detail());
    client.setQueryData(versionsQueryOptions('p1').queryKey, {
      items: [],
      nextCursor: null,
    } satisfies VersionListResponse);
    render(
      <QueryClientProvider client={client}>
        <EditorBody
          promptId="p1"
          userId="u1"
          workspaceId="ws1"
          canEdit
          categories={[]}
          selectedCategoryId="c1"
        />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('button', { name: /编辑信息/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^删除$/ })).toBeNull();
    // 编辑/复制/删除已迁到第 2 列模板项菜单（TemplateRow），此处标题区只剩标题
    expect(screen.getByRole('heading', { name: '商品文案' })).toBeTruthy();
  });
});

function installClipboard() {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(async () => undefined) },
  });
}
