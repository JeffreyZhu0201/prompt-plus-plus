// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ActionBar } from '@/components/workbench/action-bar';
import { ConflictBanner } from '@/components/workbench/conflict-banner';
import { EditorBody } from '@/components/workbench/editor-body';
import { EditorPane } from '@/components/workbench/editor-pane';
import { FillDocument, FillDocumentReadOnly } from '@/components/workbench/fill-document';
import { ModeSwitch } from '@/components/workbench/mode-switch';
import { OutboxSyncBanner } from '@/components/workbench/outbox-sync-banner';
import { VersionPane } from '@/components/workbench/version-pane';
import { promptQueryOptions, versionsQueryOptions } from '@/lib/query/client';
import { queryKeys } from '@/lib/query/keys';
import { contentHash } from '@/lib/prompt/hash';
import { enqueueOutboxEntry, outboxStorageKey } from '@/lib/workbench/outbox';
import type {
  PromptDetail,
  PromptSummary,
  VersionDetail,
  VersionListResponse,
} from '@/lib/workbench/types';
import { draftStorageKey, useWorkbenchStore } from '@/stores/workbench-store';

function summary(overrides: Partial<PromptSummary> = {}): PromptSummary {
  return {
    id: 'p1',
    categoryId: 'c1',
    title: '商品文案',
    description: '写商品介绍',
    tags: ['写作'],
    status: 'active',
    rev: 3,
    lastVersionNo: 0,
    copyCount: 0,
    lastCopiedAt: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: new Date(Date.now() - 60_000).toISOString(),
    ...overrides,
  };
}

function detail(overrides: Partial<PromptDetail> = {}): PromptDetail {
  return {
    ...summary(),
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
      { id: 't2', type: 'text', text: ' 写一段介绍。' },
      {
        id: 'b2',
        type: 'blank',
        key: 'note',
        label: '补充',
        input: 'long',
        required: false,
      },
    ],
    rawTemplate: '请为 {{product}} 写一段介绍。',
    versionCounter: 0,
    ...overrides,
  };
}

function versionSummary(overrides: Partial<VersionListResponse['items'][number]> = {}) {
  return {
    id: 'v1',
    templateId: 'p1',
    versionNo: 1,
    charCount: 812,
    useCount: 0,
    createdAt: '2026-12-20T08:00:00.000Z',
    createdBy: 'u1',
    ...overrides,
  };
}

function versionDetail(overrides: Partial<VersionDetail> = {}): VersionDetail {
  return {
    ...versionSummary({ charCount: 12, useCount: 2 }),
    blocks: [
      { id: 'vt1', type: 'text', text: '旧版 ' },
      {
        id: 'vb1',
        type: 'blank',
        key: 'product',
        label: '产品名称',
        input: 'short',
        required: true,
      },
      { id: 'vt2', type: 'text', text: ' 文案 ' },
      { id: 'vb2', type: 'blank', key: 'missing', label: '缺失项', input: 'long', required: false },
    ],
    values: { product: '旧产品' },
    compiledText: '旧版 旧产品 文案',
    contentHash: contentHash('旧版 旧产品 文案'),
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

function installClipboard(writeText = vi.fn(async (_text: string) => undefined)) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  return writeText;
}

function makeClient(prompt?: PromptDetail, versions?: VersionListResponse) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  if (prompt) client.setQueryData(promptQueryOptions(prompt.id).queryKey, prompt);
  if (prompt && versions) {
    client.setQueryData(versionsQueryOptions(prompt.id).queryKey, versions);
  }
  return client;
}

function renderBody(
  client: QueryClient,
  options: {
    promptId?: string | null;
    previewVersionId?: string | null;
    canEdit?: boolean;
    onPreviewExit?: () => void;
    onPromptDuplicated?: (prompt: PromptDetail) => void;
  } = {},
) {
  return render(
    <QueryClientProvider client={client}>
      <EditorBody
        promptId={options.promptId === undefined ? 'p1' : options.promptId}
        userId="u1"
        workspaceId="ws1"
        canEdit={options.canEdit ?? true}
        categories={[]}
        selectedCategoryId="c1"
        previewVersionId={options.previewVersionId ?? null}
        onPreviewExit={options.onPreviewExit}
        onPromptDuplicated={options.onPromptDuplicated}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  cleanup();
  window.localStorage.clear();
  useWorkbenchStore.setState({
    selectedCategoryId: null,
    selectedPromptId: null,
    collapsed: {},
    drafts: {},
    draftLoaded: {},
    promptDialog: null,
    mobilePanel: null,
    versionDrawerOpen: false,
    editModeByPrompt: {},
    highlightVersion: null,
    editorHeader: {},
  });
  installClipboard();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ModeSwitch / ActionBar / ConflictBanner / BlankChecklist', () => {
  it('ModeSwitch is a switch with disabled tooltip and toggle callback', () => {
    const onToggle = vi.fn();
    const { rerender } = render(<ModeSwitch checked={false} onToggle={onToggle} />);
    const switchButton = screen.getByRole('switch', { name: '编辑模式' });
    expect(switchButton.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(switchButton);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <ModeSwitch
        checked
        disabled
        disabledReason="只读模板，无法修改固定指令"
        onToggle={onToggle}
      />,
    );
    const disabled = screen.getByRole('switch', { name: '编辑模式' });
    expect(disabled.getAttribute('aria-checked')).toBe('true');
    expect(disabled).toHaveProperty('disabled', true);
    expect(screen.getByTitle('只读模板，无法修改固定指令')).toBeTruthy();
  });

  it('ActionBar renders labels/disabled/cooldown and invokes callbacks', () => {
    const onCopyOnly = vi.fn();
    const onSaveAndCopy = vi.fn();
    const { rerender } = render(
      <ActionBar onCopyOnly={onCopyOnly} onSaveAndCopy={onSaveAndCopy} announce="已复制" />,
    );
    fireEvent.click(screen.getByRole('button', { name: '仅复制' }));
    fireEvent.click(screen.getByRole('button', { name: '存档并复制' }));
    expect(onCopyOnly).toHaveBeenCalledTimes(1);
    expect(onSaveAndCopy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toContain('已复制');

    rerender(
      <ActionBar
        copyOnlyState="copied"
        saveState="busy"
        cooldownSeconds={12}
        onCopyOnly={onCopyOnly}
        onSaveAndCopy={onSaveAndCopy}
      />,
    );
    expect(screen.getByText('12s 后重试')).toBeTruthy();
    expect((screen.getByRole('button', { name: '已复制' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: '复制中…' }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    rerender(
      <ActionBar
        copyOnlyState="copied"
        saveState="pending"
        disabled
        disabledReason="请先处理版本冲突"
        onCopyOnly={onCopyOnly}
        onSaveAndCopy={onSaveAndCopy}
      />,
    );
    expect(screen.getByRole('button', { name: '已复制' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '存档待同步' })).toBeTruthy();
    expect(screen.getAllByTitle('请先处理版本冲突')).toHaveLength(2);
  });

  it('ConflictBanner offers load latest / duplicate / discard and disables while busy', () => {
    const onLoadLatest = vi.fn();
    const onDuplicate = vi.fn();
    const onDiscard = vi.fn();
    const { rerender } = render(
      <ConflictBanner
        onLoadLatest={onLoadLatest}
        onDuplicate={onDuplicate}
        onDiscard={onDiscard}
      />,
    );
    fireEvent.click(screen.getByText('载入最新（丢弃本地）'));
    fireEvent.click(screen.getByText('另存为副本（保留本地）'));
    fireEvent.click(screen.getByText('放弃本地改动'));
    expect(onLoadLatest).toHaveBeenCalledTimes(1);
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledTimes(1);

    rerender(
      <ConflictBanner
        busy="load"
        onLoadLatest={onLoadLatest}
        onDuplicate={onDuplicate}
        onDiscard={onDiscard}
      />,
    );
    expect(screen.getByText('载入中…')).toBeTruthy();
    expect((screen.getByText('载入中…') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('FillDocument（无必填）& read-only snapshot rendering', () => {
  it('renders blanks without required markers and shares values via draft store', () => {
    render(<FillDocument prompt={detail()} userId="u1" />);
    const input = screen.getByLabelText('产品名称') as HTMLTextAreaElement;
    expect(input.getAttribute('aria-required')).toBeNull();
    expect(screen.queryByText(/必填/)).toBeNull();
    expect((input as HTMLElement).style.width).not.toBe('');
    fireEvent.change(input, { target: { value: '咖啡' } });
    expect(input.value).toBe('咖啡');
    expect(
      JSON.parse(window.localStorage.getItem(draftStorageKey('p1', 'u1')) ?? '{}'),
    ).toMatchObject({ product: '咖啡' });
  });

  it('FillDocumentReadOnly shows snapshot values and missing marker statically', () => {
    const { container } = render(
      <FillDocumentReadOnly blocks={versionDetail().blocks} values={{ product: '旧产品' }} />,
    );
    expect(screen.getByText('旧版')).toBeTruthy();
    expect(screen.getByText('旧产品')).toBeTruthy();
    expect(screen.getByText('（未填写）')).toBeTruthy();
    expect(container.querySelectorAll('input, textarea, select')).toHaveLength(0);
  });
});

describe('VersionPane preview/delete interactions', () => {
  it('clicks snapshot row → onPreview, latest → onExitPreview; selected state', () => {
    const client = makeClient(detail(), { items: [versionSummary()], nextCursor: null });
    const onPreview = vi.fn();
    const onExitPreview = vi.fn();
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <VersionPane promptId="p1" onPreview={onPreview} onExitPreview={onExitPreview} />
      </QueryClientProvider>,
    );
    expect(screen.getByText('V1')).toBeTruthy();
    expect(screen.getByText('812 字符 · 只读快照')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '查看 V1 快照' }));
    expect(onPreview).toHaveBeenCalledWith('v1');
    expect(screen.queryByLabelText('删除 V1 快照')).toBeNull();

    fireEvent.click(screen.getByTitle('当前模板（latest）'));
    expect(onExitPreview).toHaveBeenCalledTimes(1);

    rerender(
      <QueryClientProvider client={client}>
        <VersionPane
          promptId="p1"
          canEdit
          previewVersionId="v1"
          onPreview={onPreview}
          onExitPreview={onExitPreview}
        />
      </QueryClientProvider>,
    );
    const row = screen.getByRole('button', { name: '查看 V1 快照' });
    expect(row.className).toContain('version-row--selected');
    expect(screen.getByTitle('当前模板（latest）').className).not.toContain('latest-row--selected');
    expect(screen.getByLabelText('删除 V1 快照')).toBeTruthy();
  });

  it('deletes a snapshot after confirmation (DELETE + cache removal)', async () => {
    const client = makeClient(detail({ lastVersionNo: 1 }), {
      items: [versionSummary({ useCount: 2 })],
      nextCursor: null,
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'DELETE' && url === '/api/v1/prompts/p1/versions/v1') {
        return new Response(null, { status: 204 });
      }
      if (url.startsWith('/api/v1/prompts/p1/versions')) {
        return jsonResponse({ items: [], nextCursor: null });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: '资源不存在' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
    const onExitPreview = vi.fn();
    render(
      <QueryClientProvider client={client}>
        <VersionPane promptId="p1" canEdit previewVersionId={null} onExitPreview={onExitPreview} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/使用 2 次/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('删除 V1 快照'));
    expect(await screen.findByText('删除 V1 快照？')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '删除快照' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/prompts/p1/versions/v1',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByText('V1')).toBeNull();
    });
  });

  it('highlights a freshly created version from store for 2s', async () => {
    const client = makeClient(detail(), { items: [versionSummary()], nextCursor: null });
    render(
      <QueryClientProvider client={client}>
        <VersionPane promptId="p1" />
      </QueryClientProvider>,
    );
    useWorkbenchStore.getState().highlightVersionNow('p1', 'v1');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '查看 V1 快照' }).className).toContain(
        'version-row--new',
      );
    });
  });
});

describe('EditorBody：存档并复制 / 仅复制 / 预览', () => {
  it('unfilled blanks no longer block copy (required removed): copy-only compiles empty text', async () => {
    const writeText = installClipboard();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderBody(makeClient(detail()));
    fireEvent.click(screen.getByRole('button', { name: '仅复制' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('请为  写一段介绍。'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('save-and-copy: clipboard before POST, archives V1, updates cache & highlight', async () => {
    const events: string[] = [];
    const writeText = installClipboard(
      vi.fn(async (text: string) => {
        events.push(`clipboard:${text}`);
      }),
    );
    const copiedBody = {
      deduped: false,
      copyCount: 1,
      copyId: 'copy1',
      version: { id: 'v9', versionNo: 1, createdAt: '2026-12-20T09:00:00.000Z', charCount: 15 },
      charCount: 15,
      softLimitReached: false,
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/prompts/p1/copies' && init?.method === 'POST') {
        events.push('post');
        const payload = JSON.parse(String(init.body)) as Record<string, unknown>;
        expect(payload).toMatchObject({
          rev: 3,
          values: { product: '咖啡' },
          source: 'workbench',
        });
        expect(typeof payload.clientRequestId).toBe('string');
        expect(payload.clientContentHash).toBe(contentHash('请为 咖啡 写一段介绍。'));
        return jsonResponse(copiedBody, 201);
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = makeClient(detail());
    renderBody(client);

    const input = screen.getByLabelText('产品名称');
    fireEvent.change(input, { target: { value: '咖啡' } });
    fireEvent.click(screen.getByRole('button', { name: '存档并复制' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith('请为 咖啡 写一段介绍。');
    expect(events).toEqual(['clipboard:请为 咖啡 写一段介绍。', 'post']);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '已复制' })).toBeTruthy();
    });
    const cached = client.getQueryData<PromptDetail>(promptQueryOptions('p1').queryKey);
    expect(cached).toMatchObject({ copyCount: 1, lastVersionNo: 1 });
    expect(useWorkbenchStore.getState().highlightVersion).toMatchObject({
      promptId: 'p1',
      versionId: 'v9',
    });
  });

  it('clipboard failure opens sanitized manual fallback dialog while archive still succeeds', async () => {
    installClipboard(
      vi.fn(async () => {
        throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
      }),
    );
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          deduped: false,
          copyCount: 1,
          copyId: 'copy1',
          version: { id: 'v9', versionNo: 1, createdAt: '2026-12-20T09:00:00.000Z', charCount: 15 },
          charCount: 15,
          softLimitReached: false,
        },
        201,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = makeClient(detail());
    renderBody(client);
    fireEvent.change(screen.getByLabelText('产品名称'), { target: { value: '咖啡' } });
    fireEvent.click(screen.getByRole('button', { name: '存档并复制' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('手动复制文本')).toBeTruthy();
    expect(screen.getByText('浏览器拒绝了自动复制，请手动复制')).toBeTruthy();
    const textarea = screen.getByLabelText('待复制文本') as HTMLTextAreaElement;
    expect(textarea.readOnly).toBe(true);
    expect(textarea.value).toBe('请为 咖啡 写一段介绍。');
    const cached = client.getQueryData<PromptDetail>(promptQueryOptions('p1').queryKey);
    expect(cached).toMatchObject({ copyCount: 1, lastVersionNo: 1 });
  });

  it('copy-only: writes clipboard, makes zero network requests, no archive/outbox', async () => {
    const writeText = installClipboard();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const client = makeClient(detail());
    renderBody(client);
    fireEvent.change(screen.getByLabelText('产品名称'), { target: { value: '咖啡' } });
    fireEvent.click(screen.getByRole('button', { name: '仅复制' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('请为 咖啡 写一段介绍。'));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '已复制' })).toBeTruthy();
    expect(window.localStorage.getItem(outboxStorageKey('u1'))).toBeNull();
    expect(useWorkbenchStore.getState().highlightVersion).toBeNull();
    const cached = client.getQueryData<PromptDetail>(promptQueryOptions('p1').queryKey);
    expect(cached).toMatchObject({ copyCount: 0 });
  });

  it('copy-only clipboard denial only opens manual fallback (still no network)', async () => {
    installClipboard(
      vi.fn(async () => {
        throw Object.assign(new Error('denied'), { name: 'SecurityError' });
      }),
    );
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderBody(makeClient(detail()));
    fireEvent.change(screen.getByLabelText('产品名称'), { target: { value: '咖啡' } });
    fireEvent.click(screen.getByRole('button', { name: '仅复制' }));

    expect(await screen.findByText('手动复制文本')).toBeTruthy();
    expect((screen.getByLabelText('待复制文本') as HTMLTextAreaElement).value).toBe(
      '请为 咖啡 写一段介绍。',
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(outboxStorageKey('u1'))).toBeNull();
  });

  it('keyboard: ⌘/Ctrl+Enter saves & copies, ⌘/Ctrl+Shift+Enter copies only', async () => {
    const writeText = installClipboard();
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          deduped: true,
          copyCount: 1,
          copyId: 'copy1',
          version: { id: 'v1', versionNo: 1, createdAt: '2026-12-20T09:00:00.000Z', charCount: 15 },
          charCount: 15,
          softLimitReached: false,
          dedupeOfVersionNo: 1,
        },
        200,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderBody(makeClient(detail()));
    fireEvent.change(screen.getByLabelText('产品名称'), { target: { value: '咖啡' } });

    fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenLastCalledWith('请为 咖啡 写一段介绍。');

    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('preview mode replaces column with read-only snapshot, hides copy buttons, copies compiled snapshot', async () => {
    const writeText = installClipboard();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const client = makeClient(detail(), { items: [versionSummary()], nextCursor: null });
    client.setQueryData(queryKeys.version('p1', 'v1'), versionDetail());
    const onPreviewExit = vi.fn();
    renderBody(client, { previewVersionId: 'v1', onPreviewExit });

    expect(await screen.findByText(/正在查看 V1 快照/)).toBeTruthy();
    expect(screen.getByText('旧产品')).toBeTruthy();
    expect(screen.getByText('（未填写）')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '存档并复制' })).toBeNull();
    expect(screen.queryByRole('button', { name: '仅复制' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '复制此快照文本' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('旧版 旧产品 文案'));
    expect(screen.getByRole('button', { name: '已复制' })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '返回 latest' }));
    expect(onPreviewExit).toHaveBeenCalledTimes(1);
  });
});

describe('outbox auto-sync & offline banner', () => {
  it('replays persisted outbox entry on mount, patches caches and clears storage', async () => {
    enqueueOutboxEntry(window.localStorage, 'u1', {
      promptId: 'p1',
      workspaceId: 'ws1',
      rev: 3,
      values: { product: '咖啡' },
      clientContentHash: contentHash('请为 咖啡 写一段介绍。'),
      clientRequestId: 'req-outbox-1',
      now: 1,
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/prompts/p1/copies' && init?.method === 'POST') {
        const payload = JSON.parse(String(init.body)) as Record<string, unknown>;
        expect(payload.clientRequestId).toBe('req-outbox-1');
        return jsonResponse(
          {
            deduped: false,
            copyCount: 2,
            copyId: 'copy-outbox',
            version: {
              id: 'v2',
              versionNo: 2,
              createdAt: '2026-12-20T10:00:00.000Z',
              charCount: 15,
            },
            charCount: 15,
            softLimitReached: false,
          },
          201,
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = makeClient(detail());
    render(
      <QueryClientProvider client={client}>
        <OutboxSyncBanner userId="u1" workspaceId="ws1" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(window.localStorage.getItem(outboxStorageKey('u1'))).toBeNull();
    });
    const cached = client.getQueryData<PromptDetail>(promptQueryOptions('p1').queryKey);
    expect(cached).toMatchObject({ copyCount: 2, lastVersionNo: 2 });
    expect(useWorkbenchStore.getState().highlightVersion).toMatchObject({
      promptId: 'p1',
      versionId: 'v2',
    });
  });

  it('shows offline banner when navigator.onLine is false and hides on online event', async () => {
    const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    const client = makeClient(detail());
    render(
      <QueryClientProvider client={client}>
        <OutboxSyncBanner userId="u1" workspaceId="ws1" />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText('网络断开，草稿已保存在本地')).toBeTruthy();
    });
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    fireEvent(window, new Event('online'));
    await waitFor(() => {
      expect(screen.queryByText('网络断开，草稿已保存在本地')).toBeNull();
    });
    if (original) Object.defineProperty(Navigator.prototype, 'onLine', original);
    else delete (navigator as unknown as { onLine?: boolean }).onLine;
  });
});

describe('EditorBody：行内编辑、自动保存与冲突处理（2026-12-22）', () => {
  it('enters inline edit mode, edits fixed text in place, edits blank settings without required, autosaves PATCH, exits to FILL', async () => {
    installClipboard();
    const payloads: Array<{ rev: number; blocks: Array<Record<string, unknown>> }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/prompts/p1' && init?.method === 'PATCH') {
        const payload = JSON.parse(String(init.body)) as {
          rev: number;
          blocks: Array<Record<string, unknown>>;
        };
        payloads.push(payload);
        return jsonResponse({
          prompt: {
            ...detail(),
            rev: payload.rev + 1,
            blocks: payload.blocks,
            updatedAt: '2026-12-20T10:30:00.000Z',
          },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = makeClient(detail());
    renderBody(client);

    fireEvent.keyDown(window, { key: 'e', metaKey: true });
    const inline = await screen.findByTestId('inline-editor');
    expect(screen.queryByTestId('source-editor')).toBeNull();
    expect(screen.queryByText(/必填/)).toBeNull();

    // 固定文字显示下划实线可编辑指示；点击出现就地 textarea
    const textTrigger = screen.getByRole('button', { name: /编辑固定文字：请为/ });
    expect(textTrigger.className).toContain('editor-text-editable');
    fireEvent.click(textTrigger);
    const textEditor = screen.getByLabelText('编辑固定文字') as HTMLTextAreaElement;
    expect(textEditor.tagName).toBe('TEXTAREA');
    expect(textEditor.value).toBe('请为 ');
    expect(textEditor.style.width).not.toBe('');
    expect(textEditor.style.height).not.toBe('');
    fireEvent.change(textEditor, { target: { value: '请为以下 ' } });
    // Enter 提交并立即 flush（无需等待 600ms 防抖）
    fireEvent.keyDown(textEditor, { key: 'Enter' });
    await waitFor(() => expect(payloads).toHaveLength(1));
    expect(payloads[0].rev).toBe(3);
    expect(payloads[0].blocks.find((b) => b.type === 'text')?.text).toBe('请为以下 ');
    await waitFor(() => expect(screen.getByText(/已保存 /)).toBeTruthy());
    expect(inline.isConnected).toBe(true);

    // 空位右侧「⋯」打开设置面板：只有名称/提示/输入类型，没有必填
    fireEvent.click(screen.getByRole('button', { name: '产品名称 空位设置' }));
    const panel = await screen.findByRole('dialog', { name: '空位 product 设置' });
    expect(within(panel).queryByText('必填')).toBeNull();
    expect(within(panel).queryByRole('checkbox')).toBeNull();
    fireEvent.change(within(panel).getByLabelText('名称'), { target: { value: '商品名' } });
    fireEvent.change(within(panel).getByLabelText('提示（hint）'), {
      target: { value: '如 Notion' },
    });
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '空位 product 设置' })).toBeNull(),
    );

    // 600ms 防抖：改动后未立即 PATCH，随后自动保存 rev 4
    expect(payloads).toHaveLength(1);
    expect(screen.getByText('未保存')).toBeTruthy();
    await waitFor(() => expect(payloads).toHaveLength(2), { timeout: 2500 });
    expect(payloads[1].rev).toBe(4);
    const savedBlank = payloads[1].blocks.find((b) => b.type === 'blank') as Record<
      string,
      unknown
    >;
    expect(savedBlank).toMatchObject({
      key: 'product',
      label: '商品名',
      hint: '如 Notion',
      required: false,
    });
    expect(payloads[1].blocks.find((b) => b.type === 'text')?.text).toBe('请为以下 ');

    // ⌘E 退出编辑模式 → 填写态显示新 label 与提示
    fireEvent.keyDown(window, { key: 'e', metaKey: true });
    await waitFor(() => expect(screen.getByLabelText('商品名')).toBeTruthy());
    expect(screen.getByLabelText('商品名').getAttribute('title')).toBe('如 Notion');
    const cached = client.getQueryData<PromptDetail>(promptQueryOptions('p1').queryKey);
    expect(cached?.rev).toBe(5);
  });

  it('toggle edit mode off with dirty changes flushes PATCH before returning to FILL', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        rev: number;
        blocks: Array<Record<string, unknown>>;
      };
      return jsonResponse({
        prompt: { ...detail(), rev: payload.rev + 1, blocks: payload.blocks },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderBody(makeClient(detail()));
    fireEvent.keyDown(window, { key: 'e', metaKey: true });
    await screen.findByTestId('inline-editor');
    fireEvent.click(screen.getByRole('button', { name: '产品名称 空位设置' }));
    const panel = await screen.findByRole('dialog', { name: '空位 product 设置' });
    fireEvent.change(within(panel).getByLabelText('提示（hint）'), {
      target: { value: '如 Notion' },
    });
    fireEvent.keyDown(window, { key: 'Escape' });
    // 立即关闭编辑模式：先 flush 保存再回填写态
    fireEvent.keyDown(window, { key: 'e', metaKey: true });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText('产品名称')).toBeTruthy());
    expect(screen.getByLabelText('产品名称').getAttribute('title')).toBe('如 Notion');
  });

  it('PATCH 409 → conflict banner; 载入最新 reloads rev and inline content without banner', async () => {
    let patchCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/prompts/p1' && init?.method === 'PATCH') {
        patchCount += 1;
        return jsonResponse(
          { error: { code: 'REV_CONFLICT', message: '模板已在其他位置更新' } },
          409,
        );
      }
      if (url === '/api/v1/prompts/p1' && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          prompt: {
            ...detail(),
            rev: 7,
            rawTemplate: '最新 {{product}} 模板',
            blocks: [
              { id: 'nt1', type: 'text', text: '最新 ' },
              {
                id: 'nb1',
                type: 'blank',
                key: 'product',
                label: '产品名称',
                input: 'short',
                required: true,
              },
              { id: 'nt2', type: 'text', text: ' 模板' },
            ],
          },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = makeClient(detail());
    renderBody(client);
    fireEvent.keyDown(window, { key: 'e', metaKey: true });
    await screen.findByTestId('inline-editor');
    fireEvent.click(screen.getByRole('button', { name: /编辑固定文字：请为/ }));
    const textEditor = screen.getByLabelText('编辑固定文字');
    fireEvent.change(textEditor, { target: { value: '冲突文字' } });
    fireEvent.keyDown(window, { key: 's', metaKey: true });

    await waitFor(() => expect(patchCount).toBe(1));
    expect(await screen.findByText('版本冲突')).toBeTruthy();
    expect(screen.getByText('载入最新（丢弃本地）')).toBeTruthy();
    expect(screen.getByText('另存为副本（保留本地）')).toBeTruthy();
    expect(screen.getByText('放弃本地改动')).toBeTruthy();

    fireEvent.click(screen.getByText('载入最新（丢弃本地）'));
    await waitFor(() => {
      expect(screen.queryByText('版本冲突')).toBeNull();
    });
    const cached = client.getQueryData<PromptDetail>(promptQueryOptions('p1').queryKey);
    expect(cached?.rev).toBe(7);
    // 本地草稿已重置为服务端最新正文
    await waitFor(() => {
      const content = screen.getByTestId('inline-editor').textContent ?? '';
      expect(content).toContain('最新');
      expect(content).toContain('模板');
    });
  });

  it('POST /copies 409 in fill mode → conflict banner → 另存为副本 keeps local via duplicate', async () => {
    installClipboard();
    const duplicatedPrompt = {
      ...detail({ id: 'p2', title: '商品文案 副本', rev: 1, copyCount: 0 }),
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/prompts/p1/copies' && init?.method === 'POST') {
        return jsonResponse(
          { error: { code: 'REV_CONFLICT', message: '模板已在其他位置更新' } },
          409,
        );
      }
      if (url === '/api/v1/prompts/p1/duplicate' && init?.method === 'POST') {
        const payload = JSON.parse(String(init.body)) as Record<string, unknown>;
        expect(payload).toEqual({});
        return jsonResponse({ prompt: duplicatedPrompt }, 201);
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const onDuplicated = vi.fn();
    renderBody(makeClient(detail()), { onPromptDuplicated: onDuplicated });
    fireEvent.change(screen.getByLabelText('产品名称'), { target: { value: '咖啡' } });
    fireEvent.click(screen.getByRole('button', { name: '存档并复制' }));
    expect(await screen.findByText('版本冲突')).toBeTruthy();
    fireEvent.click(screen.getByText('另存为副本（保留本地）'));
    await waitFor(() => expect(onDuplicated).toHaveBeenCalledWith(duplicatedPrompt));
  });

  it('network failure on archive: text copied, outbox persisted, later auto-synced', async () => {
    const writeText = installClipboard();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            deduped: false,
            copyCount: 1,
            copyId: 'copy-sync',
            version: {
              id: 'v5',
              versionNo: 1,
              createdAt: '2026-12-20T11:00:00.000Z',
              charCount: 15,
            },
            charCount: 15,
            softLimitReached: false,
          },
          201,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    const client = makeClient(detail());
    renderBody(client);
    fireEvent.change(screen.getByLabelText('产品名称'), { target: { value: '咖啡' } });
    fireEvent.click(screen.getByRole('button', { name: '存档并复制' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith('请为 咖啡 写一段介绍。');
    await waitFor(() => expect(screen.getByRole('button', { name: '存档待同步' })).toBeTruthy());
    const stored = JSON.parse(window.localStorage.getItem(outboxStorageKey('u1')) ?? '[]') as Array<
      Record<string, unknown>
    >;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      promptId: 'p1',
      rev: 3,
      values: { product: '咖啡' },
    });

    // 恢复网络：outbox 自动补存档
    render(
      <QueryClientProvider client={client}>
        <OutboxSyncBanner userId="u1" workspaceId="ws1" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(window.localStorage.getItem(outboxStorageKey('u1'))).toBeNull();
    });
    const cached = client.getQueryData<PromptDetail>(promptQueryOptions('p1').queryKey);
    expect(cached).toMatchObject({ copyCount: 1, lastVersionNo: 1 });
  });
});

describe('第 3 列公共 block 与块间插入（2026-12-26）', () => {
  function setupEditable() {
    const payloads: Array<{ rev: number; blocks: Array<Record<string, unknown>> }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/prompts/p1' && init?.method === 'PATCH') {
        const payload = JSON.parse(String(init.body)) as {
          rev: number;
          blocks: Array<Record<string, unknown>>;
        };
        payloads.push(payload);
        return jsonResponse({
          prompt: {
            ...detail(),
            rev: payload.rev + 1,
            blocks: payload.blocks,
            updatedAt: '2026-12-20T10:30:00.000Z',
          },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    renderBody(makeClient(detail()));
    fireEvent.keyDown(window, { key: 'e', metaKey: true });
    return payloads;
  }

  async function insertAt(buttonName: string, itemName: '文字块' | '空位') {
    fireEvent.keyDown(screen.getByRole('button', { name: buttonName }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: itemName }));
  }

  it('编辑态所有块共享公共 block 且每块前后都有插入按钮；填写态不显示插入按钮', async () => {
    const { container } = renderBody(makeClient(detail()));
    const kinds = () =>
      Array.from(container.querySelectorAll('.block')).map((node) =>
        node.getAttribute('data-block-kind'),
      );
    expect(kinds()).toEqual(['text', 'short', 'text', 'long']);
    expect(container.querySelectorAll('.block-insert')).toHaveLength(0);

    fireEvent.keyDown(window, { key: 'e', metaKey: true });
    await screen.findByTestId('inline-editor');
    expect(kinds()).toEqual(['text', 'short', 'text', 'long']);
    // 4 个块 → 5 个边界，每块前后各有一个「＋」
    expect(screen.getAllByTitle('插入新块')).toHaveLength(5);
    expect(screen.getByRole('button', { name: '在“请为”前插入新块' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '在“请为”与“产品名称”之间插入新块' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '在“补充”后插入新块' })).toBeTruthy();
  });

  it('块末尾「＋」插入文字块：新块立即聚焦，Enter 保存进 PATCH', async () => {
    const payloads = setupEditable();
    await screen.findByTestId('inline-editor');
    await insertAt('在“补充”后插入新块', '文字块');
    const input = (await screen.findByLabelText('编辑固定文字')) as HTMLTextAreaElement;
    expect(input.value).toBe('');
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: ' 尾巴' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(payloads).toHaveLength(1));
    expect(payloads[0].blocks).toHaveLength(5);
    expect(payloads[0].blocks[4]).toMatchObject({ type: 'text', text: ' 尾巴' });
    await waitFor(() => expect(screen.queryByLabelText('编辑固定文字')).toBeNull());
  });

  it('块间「＋」插入空位：自动生成唯一 key/label、聚焦输入，并保存为 short 空位', async () => {
    const payloads = setupEditable();
    await screen.findByTestId('inline-editor');
    await insertAt('在“请为”与“产品名称”之间插入新块', '空位');
    const field = (await screen.findByLabelText('新空位 1')) as HTMLTextAreaElement;
    expect(field.tagName).toBe('TEXTAREA');
    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.change(field, { target: { value: '咖啡' } });
    fireEvent.keyDown(window, { key: 's', metaKey: true });
    await waitFor(() => expect(payloads).toHaveLength(1));
    expect(payloads[0].blocks).toHaveLength(5);
    expect(payloads[0].blocks[0]).toMatchObject({ id: 't1', type: 'text' });
    expect(payloads[0].blocks[1]).toMatchObject({
      type: 'blank',
      key: 'blank1',
      label: '新空位 1',
      input: 'short',
      required: false,
    });
    expect(payloads[0].blocks[2]).toMatchObject({ id: 'b1', key: 'product' });
  });

  it('新建空文字块在失焦 / Esc / Enter 时移除；填写后 Enter 保留并保存', async () => {
    const payloads = setupEditable();
    await screen.findByTestId('inline-editor');

    await insertAt('在“请为”前插入新块', '文字块');
    fireEvent.blur(await screen.findByLabelText('编辑固定文字'));
    await waitFor(() => expect(screen.queryByLabelText('编辑固定文字')).toBeNull());
    expect(screen.getAllByTitle('插入新块')).toHaveLength(5);

    await insertAt('在“请为”前插入新块', '文字块');
    fireEvent.keyDown(await screen.findByLabelText('编辑固定文字'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByLabelText('编辑固定文字')).toBeNull());

    await insertAt('在“请为”前插入新块', '文字块');
    fireEvent.keyDown(await screen.findByLabelText('编辑固定文字'), { key: 'Enter' });
    await waitFor(() => expect(screen.queryByLabelText('编辑固定文字')).toBeNull());
    expect(screen.getAllByTitle('插入新块')).toHaveLength(5);

    await insertAt('在“请为”前插入新块', '文字块');
    const input = (await screen.findByLabelText('编辑固定文字')) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '前置 ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(payloads.length).toBeGreaterThan(0));
    expect(payloads[payloads.length - 1].blocks[0]).toMatchObject({
      type: 'text',
      text: '前置 请为 ',
    });
  });
});

describe('EditorPane wrapper (首屏填写态 + 动态编辑器 chunk)', () => {
  it('renders static fallback synchronously and then swaps to EditorBody; header switch syncs', async () => {
    const client = makeClient(detail(), { items: [], nextCursor: null });
    render(
      <QueryClientProvider client={client}>
        <EditorPane
          promptId="p1"
          userId="u1"
          workspaceId="ws1"
          canEdit
          categories={[]}
          selectedCategoryId="c1"
          onMissingPrompt={vi.fn()}
        />
      </QueryClientProvider>,
    );
    // 首屏静态填写态立即可见
    expect(screen.getByText('商品文案')).toBeTruthy();
    expect(screen.getByLabelText('产品名称')).toBeTruthy();
    // 动态 chunk 加载后出现操作条，且列头编辑开关同步为可用
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '存档并复制' })).toBeTruthy();
    });
    await waitFor(() => {
      const toggle = screen.getByRole('switch', { name: '编辑模式' });
      expect(toggle.getAttribute('aria-disabled')).toBe('false');
      expect(toggle.hasAttribute('disabled')).toBe(false);
    });
  });
});
