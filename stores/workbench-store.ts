'use client';

import { create } from 'zustand';

import type { PromptSummary } from '@/lib/workbench/types';

/**
 * 工作台 UI 状态（Zustand v5，PLAN §6.4）。
 *
 * URL 是 `c/p/v/q/sort/scope` 的真源；这里只镜像选中项供交互组件使用。
 * 不放进 store 的数据：分类树、模板列表、模板详情、版本（TanStack Query）。
 * 空位填写值（草稿）在这里，并同步到 localStorage：`pp:draft:{promptId}:{userId}`。
 */

export type MobilePanel = 'categories' | 'templates' | null;

export type PromptDialogState =
  | { type: 'create'; categoryId: string | null }
  | { type: 'edit'; prompt: PromptSummary }
  | { type: 'delete'; prompt: PromptSummary };

export function draftStorageKey(promptId: string, userId: string): string {
  return `pp:draft:${promptId}:${userId}`;
}

function readDraft(promptId: string, userId: string): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(draftStorageKey(promptId, userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string') result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

function writeDraft(promptId: string, userId: string, values: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(draftStorageKey(promptId, userId), JSON.stringify(values));
  } catch {
    // 隐私模式/存储配额：本次会话仍保留在内存
  }
}

export function readLastCategory(workspaceId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(`pp:last-category:${workspaceId}`);
  } catch {
    return null;
  }
}

export function writeLastCategory(workspaceId: string, categoryId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`pp:last-category:${workspaceId}`, categoryId);
  } catch {
    // 忽略存储失败
  }
}

type WorkbenchStore = {
  /* 选中项镜像（真源在 URL） */
  selectedCategoryId: string | null;
  selectedPromptId: string | null;
  setSelection: (categoryId: string | null, promptId: string | null) => void;

  /* 分类树折叠（默认全部展开） */
  collapsed: Record<string, boolean>;
  toggleCollapsed: (categoryId: string) => void;

  /* 草稿（空位填写值） */
  drafts: Record<string, Record<string, string>>;
  draftLoaded: Record<string, boolean>;
  ensureDraftLoaded: (promptId: string, userId: string) => void;
  setDraftValue: (promptId: string, userId: string, key: string, value: string) => void;

  /* 搜索框（列头内联） */
  searchFocusNonce: number;
  searchCloseNonce: number;
  requestSearchFocus: () => void;
  requestSearchClose: () => void;

  /* 响应式：第 4 列抽屉 / 768–1023 的图标轨浮层 */
  versionDrawerOpen: boolean;
  setVersionDrawerOpen: (open: boolean) => void;
  mobilePanel: MobilePanel;
  setMobilePanel: (panel: MobilePanel) => void;

  /* 模板对话框（新建/编辑信息/删除） */
  promptDialog: PromptDialogState | null;
  openPromptDialog: (dialog: PromptDialogState) => void;
  closePromptDialog: () => void;

  /* 编辑模式偏好（按 promptId 记忆；PLAN §6.4） */
  editModeByPrompt: Record<string, boolean>;
  setEditModePreference: (promptId: string, editing: boolean) => void;

  /* 新版本高亮（第 4 列前插后 2s，PLAN §3.5.2） */
  highlightVersion: { promptId: string; versionId: string; nonce: number } | null;
  highlightVersionNow: (promptId: string, versionId: string) => void;
  clearHighlightVersion: () => void;

  /* 编辑模式开关状态（动态加载的编辑器会话同步到列头，PLAN §3.4.1） */
  editorHeader: Record<string, { checked: boolean; disabled: boolean; disabledReason: string }>;
  setEditorHeader: (
    promptId: string,
    header: { checked: boolean; disabled: boolean; disabledReason: string },
  ) => void;
};

export const useWorkbenchStore = create<WorkbenchStore>()((set, get) => ({
  selectedCategoryId: null,
  selectedPromptId: null,
  setSelection: (categoryId, promptId) =>
    set((state) =>
      state.selectedCategoryId === categoryId && state.selectedPromptId === promptId
        ? state
        : { selectedCategoryId: categoryId, selectedPromptId: promptId },
    ),

  collapsed: {},
  toggleCollapsed: (categoryId) =>
    set((state) => ({
      collapsed: { ...state.collapsed, [categoryId]: !state.collapsed[categoryId] },
    })),

  drafts: {},
  draftLoaded: {},
  ensureDraftLoaded: (promptId, userId) => {
    const state = get();
    if (state.draftLoaded[promptId]) return;
    const values = readDraft(promptId, userId);
    set((current) => ({
      drafts: { ...current.drafts, [promptId]: values },
      draftLoaded: { ...current.draftLoaded, [promptId]: true },
    }));
  },
  setDraftValue: (promptId, userId, key, value) => {
    const current = get().drafts[promptId] ?? {};
    const next = { ...current, [key]: value };
    writeDraft(promptId, userId, next);
    set((state) => ({
      drafts: { ...state.drafts, [promptId]: next },
      draftLoaded: { ...state.draftLoaded, [promptId]: true },
    }));
  },

  searchFocusNonce: 0,
  searchCloseNonce: 0,
  requestSearchFocus: () => set((state) => ({ searchFocusNonce: state.searchFocusNonce + 1 })),
  requestSearchClose: () => set((state) => ({ searchCloseNonce: state.searchCloseNonce + 1 })),

  versionDrawerOpen: false,
  setVersionDrawerOpen: (open) => set({ versionDrawerOpen: open }),
  mobilePanel: null,
  setMobilePanel: (panel) => set({ mobilePanel: panel }),

  promptDialog: null,
  openPromptDialog: (dialog) =>
    set({ promptDialog: dialog, mobilePanel: null, versionDrawerOpen: false }),
  closePromptDialog: () => set({ promptDialog: null }),

  editModeByPrompt: {},
  setEditModePreference: (promptId, editing) =>
    set((state) => ({
      editModeByPrompt: { ...state.editModeByPrompt, [promptId]: editing },
    })),

  highlightVersion: null,
  highlightVersionNow: (promptId, versionId) =>
    set((state) => ({
      highlightVersion: {
        promptId,
        versionId,
        nonce: (state.highlightVersion?.nonce ?? 0) + 1,
      },
    })),
  clearHighlightVersion: () => set({ highlightVersion: null }),

  editorHeader: {},
  setEditorHeader: (promptId, header) =>
    set((state) => {
      const current = state.editorHeader[promptId];
      if (
        current &&
        current.checked === header.checked &&
        current.disabled === header.disabled &&
        current.disabledReason === header.disabledReason
      ) {
        return state;
      }
      return { editorHeader: { ...state.editorHeader, [promptId]: header } };
    }),
}));
