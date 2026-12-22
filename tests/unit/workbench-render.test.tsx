// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CategoryTree } from '@/components/workbench/category-tree';
import { FillDocument } from '@/components/workbench/fill-document';
import { TemplateRow } from '@/components/workbench/template-row';
import { VersionPane } from '@/components/workbench/version-pane';
import { EmptyState, ErrorPanel } from '@/components/ui/feedback';
import { promptQueryOptions, versionsQueryOptions } from '@/lib/query/client';
import type {
  CategoryNode,
  PromptDetail,
  PromptSummary,
  VersionListResponse,
} from '@/lib/workbench/types';
import { draftStorageKey, useWorkbenchStore } from '@/stores/workbench-store';

function category(
  id: string,
  name: string,
  depth: number,
  parentId: string | null,
  templateCount: number,
  children: CategoryNode[] = [],
): CategoryNode {
  return {
    id,
    parentId,
    name,
    path: name,
    depth,
    sortOrder: 0,
    templateCount,
    children,
  };
}

function fixtureTree(): CategoryNode[] {
  return [
    category('a', '我的模板', 0, null, 2, [
      category('a1', '写作', 1, 'a', 1, [category('a1x', '公众号', 2, 'a1', 0)]),
      category('a2', '工作', 1, 'a', 0),
    ]),
    category('b', '生活', 0, null, 0),
  ];
}

function promptSummary(overrides: Partial<PromptSummary> = {}): PromptSummary {
  return {
    id: 'p1',
    categoryId: 'a',
    title: '周报生成',
    description: '给团队写周报',
    tags: ['周报', '写作', '团队'],
    status: 'active',
    rev: 1,
    lastVersionNo: 0,
    copyCount: 3,
    lastCopiedAt: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    ...overrides,
  };
}

function promptDetail(overrides: Partial<PromptDetail> = {}): PromptDetail {
  return {
    ...promptSummary(),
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
      { id: 't2', type: 'text', text: ' 写一段介绍，并再次提到 ' },
      {
        id: 'b2',
        type: 'blank',
        key: 'product',
        label: '产品名称',
        input: 'short',
        required: true,
      },
      {
        id: 'b3',
        type: 'blank',
        key: 'notes',
        label: '补充素材',
        hint: '粘贴要点',
        input: 'long',
        required: false,
      },
      {
        id: 'b4',
        type: 'blank',
        key: 'tone',
        label: '语气',
        input: 'select',
        options: ['克制', '活泼'],
        required: false,
      },
    ],
    rawTemplate: '请为 {{product}} 写一段介绍',
    versionCounter: 0,
    ...overrides,
  };
}

beforeEach(() => {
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
  });
});

afterEach(() => {
  cleanup();
});

describe('CategoryTree', () => {
  it('renders the hierarchy with counts and selected state', () => {
    const onSelect = vi.fn();
    render(
      <CategoryTree
        tree={fixtureTree()}
        selectedId="a1"
        collapsed={{}}
        canEdit
        onToggle={vi.fn()}
        onSelect={onSelect}
        onAction={vi.fn()}
      />,
    );
    expect(screen.getByRole('tree', { name: '分类树' })).toBeTruthy();
    expect(screen.getAllByRole('treeitem')).toHaveLength(5);
    expect(screen.getByText('公众号')).toBeTruthy();
    expect(
      screen.getByText('我的模板').closest('[role="treeitem"]')?.getAttribute('aria-level'),
    ).toBe('1');
    expect(
      screen.getByText('公众号').closest('[role="treeitem"]')?.getAttribute('aria-level'),
    ).toBe('3');
    const selected = screen.getByText('写作').closest('[role="treeitem"]')!;
    expect(selected.getAttribute('aria-selected')).toBe('true');
    expect(selected.className).toContain('list-row--selected');
    expect(selected.getAttribute('tabindex')).toBe('0');
  });

  it('selects a node on click and toggles collapse from the chevron', () => {
    const onSelect = vi.fn();
    const onToggle = vi.fn();
    render(
      <CategoryTree
        tree={fixtureTree()}
        selectedId="a"
        collapsed={{}}
        canEdit
        onToggle={onToggle}
        onSelect={onSelect}
        onAction={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText('工作'));
    expect(onSelect).toHaveBeenCalledWith('a2');

    const toggle = screen.getByLabelText('折叠 我的模板');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith('a');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('hides children when collapsed and supports arrow navigation', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <CategoryTree
        tree={fixtureTree()}
        selectedId="a"
        collapsed={{}}
        canEdit
        onToggle={vi.fn()}
        onSelect={onSelect}
        onAction={vi.fn()}
      />,
    );
    const row = screen.getByText('我的模板').closest('[role="treeitem"]')!;
    fireEvent.keyDown(row, { key: 'ArrowDown' });
    expect(onSelect).toHaveBeenLastCalledWith('a1');
    fireEvent.keyDown(row, { key: 'ArrowUp' });
    expect(onSelect).toHaveBeenCalledTimes(1);

    rerender(
      <CategoryTree
        tree={fixtureTree()}
        selectedId="a"
        collapsed={{ a: true }}
        canEdit
        onToggle={vi.fn()}
        onSelect={onSelect}
        onAction={vi.fn()}
      />,
    );
    expect(screen.queryByText('写作')).toBeNull();
    expect(screen.getByText('生活')).toBeTruthy();
  });

  it('hides edit affordances when read-only', () => {
    render(
      <CategoryTree
        tree={fixtureTree()}
        selectedId="a"
        collapsed={{}}
        canEdit={false}
        onToggle={vi.fn()}
        onSelect={vi.fn()}
        onAction={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText('我的模板 的分类操作')).toBeNull();
    expect(screen.queryByLabelText('折叠 我的模板')).toBeTruthy();
  });
});

describe('FillDocument', () => {
  it('renders text, inline inputs, long textarea and select; shared keys stay in sync', () => {
    render(<FillDocument prompt={promptDetail()} userId="u1" />);
    const productInputs = screen.getAllByLabelText('产品名称') as HTMLInputElement[];
    expect(productInputs).toHaveLength(2);
    expect(screen.getByText(/请为/)).toBeTruthy();

    fireEvent.change(productInputs[0], { target: { value: 'Notion' } });
    expect(productInputs[0].value).toBe('Notion');
    expect(productInputs[1].value).toBe('Notion');
    const stored = JSON.parse(
      window.localStorage.getItem(draftStorageKey('p1', 'u1')) ?? '{}',
    ) as Record<string, string>;
    expect(stored.product).toBe('Notion');

    const notes = screen.getByLabelText('补充素材') as HTMLTextAreaElement;
    expect(notes.getAttribute('placeholder')).toBe('粘贴要点');
    fireEvent.change(notes, { target: { value: '本周数据' } });
    expect(notes.value).toBe('本周数据');

    const tone = screen.getByLabelText('语气') as HTMLSelectElement;
    fireEvent.change(tone, { target: { value: '克制' } });
    expect(tone.value).toBe('克制');
    expect(
      JSON.parse(window.localStorage.getItem(draftStorageKey('p1', 'u1')) ?? '{}'),
    ).toMatchObject({
      product: 'Notion',
      notes: '本周数据',
      tone: '克制',
    });
  });

  it('restores draft values from localStorage', async () => {
    window.localStorage.setItem(
      draftStorageKey('p1', 'u1'),
      JSON.stringify({ product: '已有草稿' }),
    );
    render(<FillDocument prompt={promptDetail()} userId="u1" />);
    await waitFor(() => {
      const inputs = screen.getAllByLabelText('产品名称') as HTMLInputElement[];
      expect(inputs[0].value).toBe('已有草稿');
      expect(inputs[1].value).toBe('已有草稿');
    });
  });

  it('falls back to rawTemplate when a template has no blocks', () => {
    render(
      <FillDocument prompt={promptDetail({ blocks: [], rawTemplate: '纯文本模板' })} userId="u1" />,
    );
    expect(screen.getByText('纯文本模板')).toBeTruthy();
  });
});

describe('VersionPane and feedback states', () => {
  function renderVersionPane(
    options: { lastVersionNo?: number; versions?: VersionListResponse } = {},
  ) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const detail = promptDetail({ lastVersionNo: options.lastVersionNo ?? 0 });
    client.setQueryData(promptQueryOptions('p1').queryKey, detail);
    client.setQueryData(
      versionsQueryOptions('p1').queryKey,
      options.versions ?? { items: [], nextCursor: null },
    );
    return render(
      <QueryClientProvider client={client}>
        <VersionPane promptId="p1" />
      </QueryClientProvider>,
    );
  }

  it('shows latest row; first-snapshot hint lives in the accessible header tooltip, not the list', () => {
    renderVersionPane();
    expect(screen.getByText('latest')).toBeTruthy();
    expect(screen.getByText('当前模板')).toBeTruthy();
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toContain('复制后会在这里留下第一条快照。');
    expect(document.querySelector('.version-empty')).toBeNull();
    expect(screen.getByText('3 次复制')).toBeTruthy();
  });

  it('lists existing snapshots as read-only rows', () => {
    renderVersionPane({
      lastVersionNo: 3,
      versions: {
        items: [
          {
            id: 'v1',
            templateId: 'p1',
            versionNo: 3,
            charCount: 812,
            createdAt: '2026-12-20T08:00:00.000Z',
            createdBy: null,
          },
        ],
        nextCursor: null,
      },
    });
    expect(screen.getByText('V3')).toBeTruthy();
    expect(screen.getByText('812 字符 · 只读快照')).toBeTruthy();
    expect(document.querySelector('.version-empty')).toBeNull();
    expect(screen.getByRole('tooltip').textContent).toContain('复制后会在这里留下第一条快照。');
  });

  it('shows empty state when no prompt is selected', () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <VersionPane promptId={null} />
      </QueryClientProvider>,
    );
    expect(screen.getByText('选中模板后，这里会显示版本快照。')).toBeTruthy();
  });

  it('EmptyState renders actions and ErrorPanel retries', () => {
    const onRetry = vi.fn();
    render(
      <>
        <EmptyState message="这个分类还是空的。" hint="新建一个模板">
          <button type="button">新建模板</button>
        </EmptyState>
        <ErrorPanel title="模板加载失败" message="网络异常" onRetry={onRetry} />
      </>,
    );
    expect(screen.getByText('这个分类还是空的。')).toBeTruthy();
    expect(screen.getByText('新建一个模板')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('TemplateRow', () => {
  it('shows title, tags, description and time, and selects on click', () => {
    const onSelect = vi.fn();
    render(
      <ul role="listbox" aria-label="模板列表">
        <li role="none">
          <TemplateRow
            prompt={promptSummary()}
            selected
            canEdit={false}
            tabStop
            onSelect={onSelect}
            onKeyDown={vi.fn()}
            registerRef={vi.fn()}
          />
        </li>
      </ul>,
    );
    const row = screen.getByRole('option');
    expect(row.getAttribute('aria-selected')).toBe('true');
    expect(row.getAttribute('tabindex')).toBe('0');
    expect(screen.getByText('周报生成')).toBeTruthy();
    expect(screen.getByText('给团队写周报')).toBeTruthy();
    expect(screen.getByText('#周报')).toBeTruthy();
    expect(screen.getByText('#写作')).toBeTruthy();
    expect(screen.getByText('+1')).toBeTruthy();
    expect(screen.getByText('5 分钟前')).toBeTruthy();
    fireEvent.click(screen.getByText('周报生成'));
    expect(onSelect).toHaveBeenCalledWith('p1');
  });
});
