// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AutoSizeTextarea } from '@/components/workbench/auto-size-textarea';
import { CategoryRail } from '@/components/workbench/category-rail';
import { CategoryTree } from '@/components/workbench/category-tree';
import { TemplateList } from '@/components/workbench/template-list';
import { TemplateRow } from '@/components/workbench/template-row';
import { CategorySelect } from '@/components/ui/category-select';
import { TagInput } from '@/components/ui/tag-input';
import { categoriesQueryOptions, promptsInfiniteQueryOptions } from '@/lib/query/client';
import { SORT_OPTIONS } from '@/lib/workbench/url-state';
import type { CategoryNode, PromptSummary } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

function category(id: string, name: string, sortOrder: number): CategoryNode {
  return {
    id,
    parentId: null,
    name,
    path: name,
    depth: 0,
    sortOrder,
    templateCount: 0,
    children: [],
  };
}

function summary(id: string, sortOrder = 0): PromptSummary {
  return {
    id,
    categoryId: 'cat-a',
    title: `模板 ${id}`,
    description: '描述',
    tags: ['标签'],
    status: 'active',
    sortOrder,
    rev: 1,
    lastVersionNo: 0,
    copyCount: 0,
    lastCopiedAt: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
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
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('TagInput（需求 3：Tab 生成 chip）', () => {
  function Harness({ initial = [] }: { initial?: string[] }) {
    const [tags, setTags] = useState(initial);
    const [text, setText] = useState('');
    return (
      <TagInput id="tags" tags={tags} text={text} onTagsChange={setTags} onTextChange={setText} />
    );
  }

  it('输入文字按 Tab 生成 chip 并清空输入框；空输入时 Tab 正常移动焦点', () => {
    render(<Harness />);
    const input = screen.getByLabelText('标签') as HTMLInputElement;
    expect(input).toBeTruthy();

    fireEvent.change(input, { target: { value: '写作' } });
    const tabResult = fireEvent.keyDown(input, { key: 'Tab' });
    expect(tabResult).toBe(false); // preventDefault：焦点留在输入框继续输入
    expect(screen.getByText('#写作')).toBeTruthy();
    expect(input.value).toBe('');

    // 空输入时 Tab 不被拦截（默认移动焦点）
    const emptyTab = fireEvent.keyDown(input, { key: 'Tab' });
    expect(emptyTab).toBe(true);
  });

  it('可连续添加多个标签、去重、× 删除与空输入 Backspace 删最后一个', () => {
    render(<Harness initial={['已有']} />);
    const input = screen.getByLabelText('标签') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '周报' } });
    fireEvent.keyDown(input, { key: 'Tab' });
    fireEvent.change(input, { target: { value: '周报' } });
    fireEvent.keyDown(input, { key: 'Tab' }); // 重复 → 不新增但清空
    expect(screen.getAllByText('#周报')).toHaveLength(1);
    expect(input.value).toBe('');

    expect(screen.getByText('#已有')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '移除标签 已有' }));
    expect(screen.queryByText('#已有')).toBeNull();

    // 输入框为空时 Backspace 删除最后一个
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(screen.queryByText('#周报')).toBeNull();
  });

  it('超长/超量给出中文提示并保留输入', () => {
    render(<Harness initial={['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8']} />);
    const input = screen.getByLabelText('标签') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '第九个' } });
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(screen.getByRole('alert').textContent).toContain('标签最多 8 个');
    expect(input.value).toBe('第九个');
  });

  it('单个标签超过 16 字提示且不生成 chip', () => {
    render(<Harness />);
    const input = screen.getByLabelText('标签') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'x'.repeat(17) } });
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(screen.getByRole('alert').textContent).toContain('单个标签不能超过 16 字');
    expect(input.value).toBe('x'.repeat(17));
  });
});

describe('CategorySelect 自定义下拉（需求 4）', () => {
  const options = [
    { id: 'c1', label: '我的模板' },
    { id: 'c2', label: '　写作' },
    { id: 'c3', label: '　工作' },
  ];

  function Harness() {
    const [value, setValue] = useState('c1');
    return (
      <div>
        <CategorySelect id="cat" value={value} options={options} onChange={setValue} />
        <button type="button">外部按钮</button>
      </div>
    );
  }

  it('不使用原生 select；点击展开，当前项有勾选标记，点击外部关闭', () => {
    const { container } = render(<Harness />);
    expect(container.querySelector('select')).toBeNull();
    const trigger = screen.getByRole('combobox', { name: '分类' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const list = screen.getByRole('listbox', { name: '分类' });
    const selected = withinList(list).getByRole('option', { selected: true });
    expect(selected.textContent).toContain('我的模板');
    expect(withinList(list).getAllByRole('option')).toHaveLength(3);

    fireEvent.mouseDown(screen.getByRole('button', { name: '外部按钮' }));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('键盘 ↑↓ 移动、Enter 选择、Esc 关闭', () => {
    render(<Harness />);
    const trigger = screen.getByRole('combobox', { name: '分类' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox')).toBeTruthy();
    // 初始选中 0；↓ 到 1，Enter 选择「写作」
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(trigger.getAttribute('aria-activedescendant')).toContain('option-1');
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger.textContent).toContain('写作');

    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

function withinList(list: HTMLElement) {
  return {
    getByRole: (role: string, opts?: { selected?: boolean }) =>
      Array.from(list.querySelectorAll(`[role="${role}"]`)).find((el) =>
        opts?.selected === undefined ? true : el.getAttribute('aria-selected') === 'true',
      ) as HTMLElement,
    getAllByRole: (role: string) => Array.from(list.querySelectorAll(`[role="${role}"]`)),
  };
}

describe('TemplateRow 模板菜单 / 右键菜单 / 复制（需求 2、10）', () => {
  function renderRow(canEdit = true) {
    const onDuplicate = vi.fn();
    const onSelect = vi.fn();
    render(
      <ul role="listbox" aria-label="模板列表">
        <li role="none">
          <TemplateRow
            prompt={summary('p1')}
            selected
            canEdit={canEdit}
            tabStop
            onSelect={onSelect}
            onKeyDown={vi.fn()}
            registerRef={vi.fn()}
            onDuplicate={onDuplicate}
          />
        </li>
      </ul>,
    );
    return { onDuplicate, onSelect };
  }

  it('⋯ 下拉包含编辑信息 / 复制模板 / 删除模板，并触发复制回调', async () => {
    const { onDuplicate } = renderRow();
    const menuButton = screen.getByRole('button', { name: '模板 p1 的操作' });
    fireEvent.keyDown(menuButton, { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: '编辑信息' })).toBeTruthy();
    const copyItem = screen.getByRole('menuitem', { name: '复制模板' });
    fireEvent.click(copyItem);
    expect(onDuplicate).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }));

    fireEvent.keyDown(menuButton, { key: 'Enter' });
    const deleteItem = await screen.findByRole('menuitem', { name: '删除模板' });
    fireEvent.click(deleteItem);
    expect(useWorkbenchStore.getState().promptDialog).toMatchObject({
      type: 'delete',
      prompt: { id: 'p1' },
    });
  });

  it('右键弹出同一个操作菜单，并阻止浏览器默认菜单', async () => {
    const { onDuplicate } = renderRow();
    const row = document.querySelector('[data-prompt-id="p1"]') as HTMLElement;
    const notCancelled = fireEvent.contextMenu(row, { clientX: 20, clientY: 20 });
    expect(notCancelled).toBe(false); // Radix 阻止默认右键菜单
    const copyItem = await screen.findByRole('menuitem', { name: '复制模板' });
    expect(screen.getByRole('menuitem', { name: '编辑信息' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: '删除模板' })).toBeTruthy();
    fireEvent.click(copyItem);
    expect(onDuplicate).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }));
  });

  it('只读用户不显示菜单/拖拽', () => {
    renderRow(false);
    expect(screen.queryByRole('button', { name: '模板 p1 的操作' })).toBeNull();
    const row = document.querySelector('[data-prompt-id="p1"]') as HTMLElement;
    expect(row.getAttribute('draggable')).toBe('false');
  });
});

describe('CategoryTree 拖拽重排与键盘（需求 1）', () => {
  const tree = [category('a', '我的模板', 100), category('b', '写作', 200)];

  it('同级拖放调用 onReorder；跨父级不触发', async () => {
    const onReorder = vi.fn();
    render(
      <CategoryTree
        tree={tree}
        selectedId="a"
        collapsed={{}}
        canEdit
        onToggle={vi.fn()}
        onSelect={vi.fn()}
        onAction={vi.fn()}
        onReorder={onReorder}
      />,
    );
    const rowA = screen.getByText('我的模板').closest('[role="treeitem"]') as HTMLElement;
    const rowB = screen.getByText('写作').closest('[role="treeitem"]') as HTMLElement;
    expect(rowA.getAttribute('draggable')).toBe('true');

    fireEvent.dragStart(rowA);
    fireEvent.dragOver(rowB);
    expect(rowB.getAttribute('data-drop')).toBe('after');
    fireEvent.drop(rowB);
    await waitFor(() => expect(onReorder).toHaveBeenCalledWith(null, ['b', 'a']));
    expect(rowB.getAttribute('data-drop')).toBeNull();
  });

  it('Alt+↑/↓ 键盘重排', () => {
    const onAction = vi.fn();
    render(
      <CategoryTree
        tree={tree}
        selectedId="a"
        collapsed={{}}
        canEdit
        onToggle={vi.fn()}
        onSelect={vi.fn()}
        onAction={onAction}
      />,
    );
    const rowA = screen.getByText('我的模板').closest('[role="treeitem"]') as HTMLElement;
    fireEvent.keyDown(rowA, { key: 'ArrowDown', altKey: true });
    expect(onAction).toHaveBeenCalledWith({ type: 'move-down', node: tree[0] });
  });
});

describe('CategoryRail 乐观更新与失败回滚（需求 1）', () => {
  it('拖放后立即重排缓存；POST 失败回滚并重新拉取', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const workspaceId = 'ws1';
    const initial = [category('a', '我的模板', 100), category('b', '写作', 200)];
    client.setQueryData(categoriesQueryOptions(workspaceId).queryKey, initial);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/categories/reorder' && init?.method === 'POST') {
        return jsonResponse({ error: { code: 'INTERNAL', message: '服务器错误' } }, 500);
      }
      if (url.startsWith('/api/v1/categories?')) {
        return jsonResponse({ tree: initial });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <QueryClientProvider client={client}>
        <CategoryRail workspaceId={workspaceId} selectedId="a" canEdit first onSelect={vi.fn()} />
      </QueryClientProvider>,
    );

    const rowA = screen.getByText('我的模板').closest('[role="treeitem"]') as HTMLElement;
    const rowB = screen.getByText('写作').closest('[role="treeitem"]') as HTMLElement;
    fireEvent.dragStart(rowA);
    fireEvent.dragOver(rowB);
    fireEvent.drop(rowB);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/categories/reorder',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    const postCall = fetchMock.mock.calls.find(([url]) => url === '/api/v1/categories/reorder');
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      workspaceId,
      parentId: null,
      orderedIds: ['b', 'a'],
    });

    await waitFor(() => {
      const cached = client.getQueryData<CategoryNode[]>(
        categoriesQueryOptions(workspaceId).queryKey,
      );
      expect(cached?.map((node) => node.id)).toEqual(['a', 'b']);
    });
  });
});

describe('TemplateList 手动排序拖拽与复制（需求 2）', () => {
  function setup() {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Infinity },
        mutations: { retry: false },
      },
    });
    const workspaceId = 'ws1';
    const params = {
      workspaceId,
      categoryId: 'cat-a',
      q: '',
      sort: 'manual' as const,
      includeChildren: false,
    };
    client.setQueryData(promptsInfiniteQueryOptions(params).queryKey, {
      pages: [{ items: [summary('p1', 100), summary('p2', 200)], nextCursor: null }],
      pageParams: [null],
    });
    client.setQueryData(categoriesQueryOptions(workspaceId).queryKey, [
      category('cat-a', '分类', 100),
    ]);
    const onSelectPrompt = vi.fn();
    let reordered = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/prompts/reorder' && init?.method === 'POST') {
        const payload = JSON.parse(String(init.body)) as { orderedIds: string[] };
        reordered = true;
        return jsonResponse({
          items: payload.orderedIds.map((id, index) => ({ id, sortOrder: (index + 1) * 100 })),
        });
      }
      if (url === '/api/v1/prompts/p1/duplicate' && init?.method === 'POST') {
        return jsonResponse({ prompt: { ...summary('p-new'), title: '模板 p1 副本' } }, 201);
      }
      if (url.startsWith('/api/v1/prompts?')) {
        return jsonResponse({
          items: reordered
            ? [summary('p2', 100), summary('p1', 200)]
            : [summary('p1', 100), summary('p2', 200)],
          nextCursor: null,
        });
      }
      if (url.startsWith('/api/v1/categories?')) {
        return jsonResponse({ tree: [category('cat-a', '分类', 100)] });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <QueryClientProvider client={client}>
        <TemplateList
          workspaceId={workspaceId}
          categories={[category('cat-a', '分类', 100)]}
          selectedCategoryId="cat-a"
          selectedPromptId="p1"
          q=""
          sort="manual"
          scope="self"
          canEdit
          onQueryChange={vi.fn()}
          onSelectPrompt={onSelectPrompt}
        />
      </QueryClientProvider>,
    );
    return { client, params, fetchMock, onSelectPrompt };
  }

  it('手动排序下拖拽调用批量 reorder 接口并乐观更新顺序', async () => {
    const { client, params, fetchMock } = setup();
    await screen.findByText('模板 p1');
    const rowA = document.querySelector('[data-prompt-id="p1"]') as HTMLElement;
    const rowB = document.querySelector('[data-prompt-id="p2"]') as HTMLElement;
    // jsdom 无布局（矩形高度 0）时按 after 处理：把 p1 拖到 p2 之后
    fireEvent.dragStart(rowA);
    fireEvent.dragOver(rowB);
    expect(rowB.getAttribute('data-drop')).toBe('after');
    fireEvent.drop(rowB);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/prompts/reorder',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    const postCall = fetchMock.mock.calls.find(([url]) => url === '/api/v1/prompts/reorder');
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      workspaceId: 'ws1',
      categoryId: 'cat-a',
      orderedIds: ['p2', 'p1'],
    });
    const cached = client.getQueryData<{
      pages: Array<{ items: PromptSummary[] }>;
    }>(promptsInfiniteQueryOptions(params).queryKey);
    expect(cached?.pages[0].items.map((item) => item.id)).toEqual(['p2', 'p1']);
  });

  it('模板行「复制模板」调用 duplicate，提示并选中新模板', async () => {
    const { fetchMock, onSelectPrompt } = setup();
    await screen.findByText('模板 p1');
    const menuButton = screen.getByRole('button', { name: '模板 p1 的操作' });
    fireEvent.keyDown(menuButton, { key: 'Enter' });
    const copyItem = await screen.findByRole('menuitem', { name: '复制模板' });
    fireEvent.click(copyItem);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/prompts/p1/duplicate',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    await waitFor(() => expect(onSelectPrompt).toHaveBeenCalledWith('p-new'));
  });

  it('SORT_OPTIONS 暴露手动排序', () => {
    expect(SORT_OPTIONS.map((option) => option.value)).toContain('manual');
  });
});

describe('AutoSizeTextarea（需求 6）', () => {
  it('文字变长自动扩宽，达到上限后增高换行；内容在文档流内占位', () => {
    function Harness() {
      const [value, setValue] = useState('短');
      return (
        <div style={{ width: 200 }}>
          <button
            type="button"
            onClick={() => setValue('这是一段非常非常长的固定文字内容需要换行显示')}
          >
            变长
          </button>
          <AutoSizeTextarea
            value={value}
            onChange={setValue}
            ariaLabel="测试编辑框"
            sizeOptions={{
              maxWidth: 120,
              charWidth: 10,
              lineHeight: 20,
              paddingX: 4,
              paddingY: 4,
              minHeight: 24,
            }}
          />
        </div>
      );
    }
    render(<Harness />);
    const field = screen.getByLabelText('测试编辑框') as HTMLTextAreaElement;
    const initialWidth = parseFloat(field.style.width);
    const initialHeight = parseFloat(field.style.height);
    expect(initialWidth).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '变长' }));
    expect(parseFloat(field.style.width)).toBe(120);
    expect(parseFloat(field.style.height)).toBeGreaterThan(initialHeight);
  });
});
