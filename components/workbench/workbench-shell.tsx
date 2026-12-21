'use client';

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CategoryRail } from '@/components/workbench/category-rail';
import { EditorPane } from '@/components/workbench/editor-pane';
import { NarrowNotice } from '@/components/workbench/narrow-notice';
import { ResponsiveRail } from '@/components/workbench/responsive-rail';
import { TemplateList } from '@/components/workbench/template-list';
import { TopBar } from '@/components/workbench/top-bar';
import { VersionPane } from '@/components/workbench/version-pane';
import { pushToast } from '@/components/ui/toast';
import type { PromptListParams } from '@/lib/api/client';
import {
  categoriesQueryOptions,
  promptQueryOptions,
  promptsInfiniteQueryOptions,
  versionsQueryOptions,
} from '@/lib/query/client';
import { queryKeys } from '@/lib/query/keys';
import { findCategory, resolveCategory } from '@/lib/workbench/category-tree';
import { flushActiveEditor, hasDirtyEditor } from '@/lib/workbench/editor-controller';
import type { PromptDetail, PromptSummary, Role, WorkspaceInfo } from '@/lib/workbench/types';
import {
  buildWorkbenchSearch,
  parseWorkbenchUrl,
  patchWorkbenchUrl,
  sameWorkbenchState,
  workbenchHref,
  type WorkbenchQueryPatch,
  type WorkbenchUrlState,
} from '@/lib/workbench/url-state';
import { readLastCategory, useWorkbenchStore, writeLastCategory } from '@/stores/workbench-store';

const TemplateDialogs = dynamic(
  () => import('@/components/workbench/template-dialogs').then((mod) => mod.TemplateDialogs),
  { ssr: false },
);

const OutboxSyncBanner = dynamic(
  () => import('@/components/workbench/outbox-sync-banner').then((mod) => mod.OutboxSyncBanner),
  { ssr: false },
);

export type WorkbenchShellProps = {
  workspace: WorkspaceInfo;
  role: Role;
  userId: string;
  defaultCategoryId: string | null;
  /** 服务端解析后的规范化查询串（不含 `?`）。 */
  initialQueryString: string;
  initialNotice: 'stale' | null;
};

/**
 * 四栏工作台（PLAN §3.2 / §6.6 / §7.5）。
 *
 * - URL query 是选中分类/模板/搜索/排序/范围的真源；本地状态先更新以获得即时反馈，
 *   再用 `router.replace(..., { scroll: false })` 同步地址栏与 RSC 数据。
 * - 数据读取全部走 TanStack Query（与 RSC 预取相同的 key/setQueryData 水合）。
 * - 响应式：≥1280 四列；1024–1279 第 4 列变右侧抽屉；768–1023 图标轨 + 浮层；<768 只读提示。
 */
export function WorkbenchShell({
  workspace,
  role,
  userId,
  defaultCategoryId,
  initialQueryString,
  initialNotice,
}: WorkbenchShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const canEdit = role === 'owner' || role === 'editor';

  const [state, setState] = useState<WorkbenchUrlState>(() =>
    parseWorkbenchUrl(new URLSearchParams(initialQueryString)),
  );
  const stateRef = useRef(state);
  stateRef.current = state;

  const updateUrl = useCallback(
    (patch: WorkbenchQueryPatch) => {
      const previous = stateRef.current;
      const next = patchWorkbenchUrl(previous, patch);
      if (buildWorkbenchSearch(next) === buildWorkbenchSearch(previous)) return;
      stateRef.current = next;
      setState(next);
      router.replace(workbenchHref(pathname, next), { scroll: false });
    },
    [pathname, router],
  );

  // RSC 重新渲染（例如前进/后退）时同步；只接受与当前地址栏一致的响应，
  // 避免较早的导航响应覆盖本地刚刚自动选中的模板。
  useEffect(() => {
    const incoming = parseWorkbenchUrl(new URLSearchParams(initialQueryString));
    const fromLocation = parseWorkbenchUrl(new URLSearchParams(window.location.search));
    if (!sameWorkbenchState(incoming, fromLocation)) return;
    if (!sameWorkbenchState(incoming, stateRef.current)) {
      stateRef.current = incoming;
      setState(incoming);
    }
  }, [initialQueryString]);

  // 浏览器前进/后退：原生 popstate 也同步 URL
  useEffect(() => {
    const onPopState = () => {
      if (hasDirtyEditor()) void flushActiveEditor();
      const incoming = parseWorkbenchUrl(new URLSearchParams(window.location.search));
      stateRef.current = incoming;
      setState(incoming);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const categoriesQuery = useQuery(categoriesQueryOptions(workspace.id));
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);

  // 只有 URL 缺 c 时，用当前选中模板所属分类作为回退（深链仅带 p）
  const pinnedPromptQuery = useQuery({
    ...promptQueryOptions(state.c ? '' : (state.p ?? '')),
    enabled: Boolean(state.p && !state.c),
  });
  const inferredCategoryId =
    !state.c && pinnedPromptQuery.data
      ? (findCategory(categories, pinnedPromptQuery.data.categoryId)?.id ?? null)
      : null;
  const resolved = resolveCategory(categories, state.c, inferredCategoryId ?? defaultCategoryId);
  const selectedCategoryId = resolved.category?.id ?? null;

  const listParams: PromptListParams = {
    workspaceId: workspace.id,
    categoryId: state.q ? null : selectedCategoryId,
    q: state.q,
    sort: state.sort,
    includeChildren: state.scope === 'children',
  };
  const listQuery = useInfiniteQuery(promptsInfiniteQueryOptions(listParams));

  const setSelection = useWorkbenchStore((s) => s.setSelection);
  const setMobilePanel = useWorkbenchStore((s) => s.setMobilePanel);
  const requestSearchClose = useWorkbenchStore((s) => s.requestSearchClose);
  const requestSearchFocus = useWorkbenchStore((s) => s.requestSearchFocus);
  const setVersionDrawerOpen = useWorkbenchStore((s) => s.setVersionDrawerOpen);
  const promptDialogOpen = useWorkbenchStore((s) => s.promptDialog !== null);
  const versionDrawerOpen = useWorkbenchStore((s) => s.versionDrawerOpen);
  const mobilePanel = useWorkbenchStore((s) => s.mobilePanel);

  const notifiedStaleRef = useRef<string | null>(null);
  const missingPromptIdsRef = useRef<Set<string>>(new Set());
  const bootedRef = useRef(false);

  // 首次挂载提示：服务端发现的失效深链
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    if (initialNotice === 'stale') {
      const initial = parseWorkbenchUrl(new URLSearchParams(initialQueryString));
      notifiedStaleRef.current = initial.c;
      pushToast('内容不存在或已删除', 'error');
    }
  }, [initialNotice, initialQueryString]);

  // 记住上次分类：URL 缺 c 且未指定 p 时读取 localStorage
  useEffect(() => {
    if (!categoriesQuery.data) return;
    const current = stateRef.current;
    if (current.c || current.p) return;
    const stored = readLastCategory(workspace.id);
    if (stored && findCategory(categories, stored)) updateUrl({ c: stored });
  }, [categoriesQuery.data, categories, updateUrl, workspace.id]);

  // 选中分类变更时写回 localStorage
  useEffect(() => {
    if (selectedCategoryId) writeLastCategory(workspace.id, selectedCategoryId);
  }, [selectedCategoryId, workspace.id]);

  // 失效的分类 id（分类被删除）：回退到默认分类并清空模板选择
  useEffect(() => {
    if (!categoriesQuery.data) return;
    const current = stateRef.current;
    if (!current.c) return;
    const check = resolveCategory(categories, current.c, defaultCategoryId);
    if (!check.stale) return;
    if (notifiedStaleRef.current === current.c) notifiedStaleRef.current = null;
    updateUrl({ c: check.category?.id ?? null, p: null, v: null });
  }, [categoriesQuery.data, categories, defaultCategoryId, updateUrl]);

  // 默认选择该列表中的第一个模板（最近更新）
  useEffect(() => {
    if (state.p) return;
    if (listQuery.isPending || listQuery.isError) return;
    const items = listQuery.data?.pages.flatMap((page) => page.items) ?? [];
    const first = items.find((item) => !missingPromptIdsRef.current.has(item.id));
    if (first) updateUrl({ p: first.id });
  }, [state.p, listQuery.isPending, listQuery.isError, listQuery.data, updateUrl]);

  // 选中项镜像到 Zustand（URL 仍是真源）
  useEffect(() => {
    setSelection(selectedCategoryId, state.p);
  }, [selectedCategoryId, state.p, setSelection]);

  // 全局快捷键：⌘K / Ctrl+K 聚焦搜索；Esc 关闭响应式抽屉/浮层（弹窗由 Radix 自己处理）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (window.matchMedia('(max-width: 1023px)').matches) setMobilePanel('templates');
        setVersionDrawerOpen(false);
        requestSearchFocus();
        return;
      }
      if (event.key !== 'Escape') return;
      if (useWorkbenchStore.getState().promptDialog) return;
      if (document.querySelector('.modal-content')) return;
      if (stateRef.current.v) updateUrl({ v: null });
      setVersionDrawerOpen(false);
      setMobilePanel(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [requestSearchFocus, setVersionDrawerOpen, setMobilePanel, updateUrl]);

  // 切换模板/分类/进入预览前：编辑态 dirty 先 flush 保存，失败则中止切换或预览
  const runWithFlushGuard = useCallback((action: () => void) => {
    if (!hasDirtyEditor()) {
      action();
      return;
    }
    void flushActiveEditor().then((outcome) => {
      if (outcome.ok) action();
      else pushToast(outcome.message ?? '保存失败，请重试后再切换', 'error');
    });
  }, []);

  const selectCategory = useCallback(
    (categoryId: string) => {
      runWithFlushGuard(() => {
        setMobilePanel(null);
        requestSearchClose();
        updateUrl({ c: categoryId, p: null, v: null, q: '' });
      });
    },
    [requestSearchClose, runWithFlushGuard, setMobilePanel, updateUrl],
  );

  const selectPrompt = useCallback(
    (promptId: string) => {
      runWithFlushGuard(() => {
        setMobilePanel(null);
        setVersionDrawerOpen(false);
        updateUrl({ p: promptId, v: null });
      });
    },
    [runWithFlushGuard, setMobilePanel, setVersionDrawerOpen, updateUrl],
  );

  const handlePreview = useCallback(
    (versionId: string) => {
      runWithFlushGuard(() => {
        updateUrl({ v: versionId });
      });
    },
    [runWithFlushGuard, updateUrl],
  );

  const handleExitPreview = useCallback(() => {
    updateUrl({ v: null });
  }, [updateUrl]);

  const changeQuery = useCallback(
    (patch: WorkbenchQueryPatch) => {
      if (
        patch.q &&
        typeof window !== 'undefined' &&
        window.matchMedia('(max-width: 1023px)').matches
      ) {
        setMobilePanel('templates');
      }
      updateUrl(patch);
    },
    [setMobilePanel, updateUrl],
  );

  const handleCreated = useCallback(
    (prompt: PromptDetail) => {
      runWithFlushGuard(() => {
        requestSearchClose();
        updateUrl({ c: prompt.categoryId, p: prompt.id, q: '', v: null });
      });
    },
    [requestSearchClose, runWithFlushGuard, updateUrl],
  );

  const handleUpdated = useCallback(
    (prompt: PromptDetail, previousCategoryId: string) => {
      if (previousCategoryId !== prompt.categoryId) {
        runWithFlushGuard(() => {
          updateUrl({ c: prompt.categoryId, p: prompt.id, v: null });
        });
      }
    },
    [runWithFlushGuard, updateUrl],
  );

  const handleDeleted = useCallback(
    (prompt: PromptSummary) => {
      if (stateRef.current.p === prompt.id) updateUrl({ p: null, v: null });
    },
    [updateUrl],
  );

  const handlePromptDuplicated = useCallback(
    (prompt: PromptDetail) => {
      queryClient.setQueryData(promptQueryOptions(prompt.id).queryKey, prompt);
      queryClient.setQueryData(versionsQueryOptions(prompt.id).queryKey, {
        items: [],
        nextCursor: null,
      });
      updateUrl({ c: prompt.categoryId, p: prompt.id, v: null });
      void queryClient.invalidateQueries({ queryKey: queryKeys.promptsRoot(workspace.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories(workspace.id) });
    },
    [queryClient, updateUrl, workspace.id],
  );

  const handleMissingPrompt = useCallback(
    (missingId: string) => {
      missingPromptIdsRef.current.add(missingId);
      if (stateRef.current.p === missingId) updateUrl({ p: null, v: null });
      void queryClient.invalidateQueries({ queryKey: queryKeys.promptsRoot(workspace.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories(workspace.id) });
    },
    [queryClient, updateUrl, workspace.id],
  );

  function closeOverlays() {
    setVersionDrawerOpen(false);
    setMobilePanel(null);
  }

  return (
    <>
      <a href="#workbench-editor" className="skip-link">
        跳到编辑区
      </a>
      <main
        className="workbench"
        aria-label="Prompt++ 工作台"
        data-version-drawer={versionDrawerOpen ? 'open' : 'closed'}
        data-mobile-panel={mobilePanel ?? 'none'}
      >
        <TopBar workspace={workspace} role={role} />
        <OutboxSyncBanner userId={userId} workspaceId={workspace.id} />
        <CategoryRail
          workspaceId={workspace.id}
          selectedId={selectedCategoryId}
          canEdit={canEdit}
          first
          onSelect={selectCategory}
        />
        <TemplateList
          workspaceId={workspace.id}
          categories={categories}
          selectedCategoryId={selectedCategoryId}
          selectedPromptId={state.p}
          q={state.q}
          sort={state.sort}
          scope={state.scope}
          canEdit={canEdit}
          onQueryChange={changeQuery}
          onSelectPrompt={selectPrompt}
        />
        <EditorPane
          promptId={state.p}
          userId={userId}
          workspaceId={workspace.id}
          canEdit={canEdit}
          categories={categories}
          selectedCategoryId={selectedCategoryId}
          previewVersionId={state.v}
          onPreviewExit={handleExitPreview}
          onPromptDuplicated={handlePromptDuplicated}
          onMissingPrompt={handleMissingPrompt}
        />
        <VersionPane
          promptId={state.p}
          canEdit={canEdit}
          previewVersionId={state.v}
          onPreview={handlePreview}
          onExitPreview={handleExitPreview}
        />
        <ResponsiveRail />
        <div className="workbench__backdrop" onClick={closeOverlays} aria-hidden="true" />
      </main>

      <NarrowNotice workspaceSlug={workspace.slug} />

      {promptDialogOpen ? (
        <TemplateDialogs
          workspaceId={workspace.id}
          categories={categories}
          selectedCategoryId={selectedCategoryId}
          canEdit={canEdit}
          onCreated={handleCreated}
          onUpdated={handleUpdated}
          onDeleted={handleDeleted}
        />
      ) : null}
    </>
  );
}
