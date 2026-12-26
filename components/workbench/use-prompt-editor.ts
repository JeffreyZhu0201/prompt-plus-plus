'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import { pushToast } from '@/components/ui/toast';
import { ApiClientError, apiErrorMessage } from '@/lib/api/client';
import type { BlankSettingsPatch } from '@/components/workbench/blank-settings-panel';
import { LIMITS } from '@/lib/limits';
import { render } from '@/lib/prompt/blocks';
import {
  createInsertBlock,
  insertBlockAt,
  removeBlockById,
  resolveInsertIndex,
  type InsertAnchor,
  type InsertBlockKind,
} from '@/lib/workbench/block-ops';
import { fetchPrompt, patchCachedPrompt, promptQueryOptions } from '@/lib/query/client';
import { duplicatePromptRemote, patchPromptRemote } from '@/lib/workbench/copy-client';
import type { FlushOutcome } from '@/lib/workbench/copy-actions';
import { registerEditorController } from '@/lib/workbench/editor-controller';
import {
  canToggleEditMode,
  editorReducer,
  initialEditorState,
  saveStatusLabel,
  type EditorState,
} from '@/lib/workbench/editor-machine';
import type { PromptBlock, PromptDetail } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

export type BlankMetaPatch = BlankSettingsPatch;

let clientBlockCounter = 0;

function makeClientBlockId(): string {
  clientBlockCounter += 1;
  return `c${Date.now().toString(36)}${clientBlockCounter.toString(36)}`.slice(0, 24);
}

/** 深拷贝 blocks 并补齐缺失 id，避免直接修改 query 缓存对象。 */
export function cloneDraftBlocks(blocks: PromptBlock[]): PromptBlock[] {
  return blocks.map((block) =>
    block.type === 'text'
      ? { ...block, id: block.id ?? makeClientBlockId() }
      : {
          ...block,
          id: block.id ?? makeClientBlockId(),
          ...(block.options ? { options: [...block.options] } : {}),
        },
  );
}

/**
 * 发送/保存前的规范化：
 * - 丢弃空文本块并合并相邻文本块；
 * - 空位 label 为空时回退为 key，按 schema 限额截断；
 * - `required` 显式写 false（必填 UI/校验已移除，字段仅为兼容保留）。
 */
export function sanitizeBlocksForSave(blocks: PromptBlock[]): PromptBlock[] {
  const result: PromptBlock[] = [];
  for (const block of blocks) {
    if (block.type === 'text') {
      if (block.text.length === 0) continue;
      const last = result[result.length - 1];
      if (last && last.type === 'text') {
        result[result.length - 1] = { ...last, text: last.text + block.text };
      } else {
        result.push({ id: block.id ?? makeClientBlockId(), type: 'text', text: block.text });
      }
      continue;
    }
    const input = block.input ?? 'short';
    const label = Array.from((block.label ?? '').trim() || block.key)
      .slice(0, LIMITS.blankLabel)
      .join('');
    const hint =
      block.hint !== undefined
        ? Array.from(block.hint).slice(0, LIMITS.blankHint).join('')
        : undefined;
    const options =
      input === 'select' && block.options ? block.options.slice(0, LIMITS.blankOptions) : undefined;
    result.push({
      id: block.id ?? makeClientBlockId(),
      type: 'blank',
      key: block.key,
      label,
      ...(hint !== undefined ? { hint } : {}),
      input,
      ...(options !== undefined ? { options } : {}),
      required: false,
      maxLength: block.maxLength ?? (input === 'long' ? 4000 : 200),
      ...(block.defaultValue !== undefined ? { defaultValue: block.defaultValue } : {}),
    });
  }
  return result;
}

export function templateLimitMessages(raw: string, blocks: PromptBlock[]): string[] {
  const messages: string[] = [];
  if (raw.length > LIMITS.rawTemplate) {
    messages.push(`源码超过 ${LIMITS.rawTemplate.toLocaleString('en-US')} 字符上限`);
  }
  if (blocks.length > LIMITS.blocks) {
    messages.push(`Block 数量超过 ${LIMITS.blocks} 个上限`);
  }
  const blanks = blocks.filter((block) => block.type === 'blank').length;
  if (blanks > LIMITS.blanks) {
    messages.push(`空位数量超过 ${LIMITS.blanks} 个上限`);
  }
  return messages;
}

function stripBlockIds(blocks: PromptBlock[]): unknown[] {
  return blocks.map((block) => {
    if (block.type === 'text') return { type: 'text', text: block.text };
    const { id: _id, ...rest } = block;
    return rest;
  });
}

function blocksSignature(blocks: PromptBlock[]): string {
  return JSON.stringify(stripBlockIds(sanitizeBlocksForSave(blocks)));
}

export type UsePromptEditorParams = {
  prompt: PromptDetail | undefined;
  workspaceId: string;
  userId: string;
  canEdit: boolean;
  previewActive: boolean;
};

export type PromptEditorApi = {
  state: EditorState;
  draftBlocks: PromptBlock[];
  values: Record<string, string>;
  warnings: string[];
  saveError: string | null;
  saveStatus: string;
  canToggle: boolean;
  isDirty: () => boolean;
  effectiveBlocks: PromptBlock[];
  toggleEditMode: () => Promise<void>;
  updateTextBlock: (blockId: string, text: string) => void;
  updateBlankMeta: (key: string, patch: BlankMetaPatch) => void;
  insertBlock: (anchor: InsertAnchor, kind: InsertBlockKind) => string | null;
  removeBlock: (blockId: string) => void;
  setValue: (key: string, value: string) => void;
  flush: () => Promise<FlushOutcome>;
  loadLatest: () => Promise<boolean>;
  duplicateLocal: () => Promise<PromptDetail>;
  discardLocal: () => Promise<void>;
  markConflict: () => void;
};

/**
 * 第 3 列编辑器会话（PLAN §3.4 / §3.5.3 / 2026-12-22 行内编辑改造）：
 * - 编辑模式状态机（FILL / EDIT / SAVING / CONFLICT / PREVIEW）；
 * - 草稿以 blocks 为主（固定文字 + 空位元数据），不再维护 rawTemplate 源码；
 * - 600ms 防抖自动保存（PATCH 带 rev）、网络失败指数退避重试 3 次、409 冲突；
 * - 空位填写值仍由 Zustand 草稿 + localStorage 管理；
 * - 向 editor-controller 注册 flush，供切模板/分类/进入预览前调用。
 */
export function usePromptEditor({
  prompt,
  workspaceId,
  userId,
  canEdit,
  previewActive,
}: UsePromptEditorParams): PromptEditorApi {
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(editorReducer, prompt?.rev ?? 1, initialEditorState);
  const [draftBlocks, setDraftBlocks] = useState<PromptBlock[]>(() =>
    cloneDraftBlocks(prompt?.blocks ?? []),
  );
  const [saveError, setSaveError] = useState<string | null>(null);

  const promptId = prompt?.id ?? null;
  const storeValues = useWorkbenchStore((s) => (promptId ? s.drafts[promptId] : undefined));
  const ensureDraftLoaded = useWorkbenchStore((s) => s.ensureDraftLoaded);
  const setDraftValue = useWorkbenchStore((s) => s.setDraftValue);
  const setEditModePreference = useWorkbenchStore((s) => s.setEditModePreference);
  const values = useMemo(() => storeValues ?? {}, [storeValues]);

  const promptRef = useRef(prompt);
  const stateRef = useRef(state);
  const blocksRef = useRef(draftBlocks);
  const revRef = useRef(prompt?.rev ?? 1);
  const dirtyRef = useRef(false);
  const conflictRef = useRef(false);
  const canEditRef = useRef(canEdit);
  const previewRef = useRef(previewActive);
  const debounceTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const savingPromiseRef = useRef<Promise<FlushOutcome> | null>(null);
  const flushRef = useRef<() => Promise<FlushOutcome>>(async () => ({
    ok: true,
    rev: 0,
    blocks: [],
  }));

  promptRef.current = prompt;
  stateRef.current = state;
  blocksRef.current = draftBlocks;
  canEditRef.current = canEdit;
  previewRef.current = previewActive;

  const warnings = useMemo(
    () => templateLimitMessages(render(draftBlocks as Parameters<typeof render>[0]), draftBlocks),
    [draftBlocks],
  );

  useEffect(() => {
    if (prompt) ensureDraftLoaded(prompt.id, userId);
  }, [prompt, userId, ensureDraftLoaded]);

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const clearRetry = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    clearDebounce();
    clearRetry();
  }, [clearDebounce, clearRetry]);

  const resetLocalFromPrompt = useCallback((next: PromptDetail) => {
    const cloned = cloneDraftBlocks(next.blocks);
    blocksRef.current = cloned;
    revRef.current = next.rev;
    setDraftBlocks(cloned);
    setSaveError(null);
  }, []);

  /* —— 提示词切换 / 首次加载：重置会话 —— */
  useEffect(() => {
    if (!prompt) return;
    clearTimers();
    retryCountRef.current = 0;
    dirtyRef.current = false;
    conflictRef.current = false;
    resetLocalFromPrompt(prompt);
    dispatch({ type: 'PROMPT_CHANGED', rev: prompt.rev });
    const preferEdit = useWorkbenchStore.getState().editModeByPrompt[prompt.id];
    if (preferEdit && canToggleEditMode(canEditRef.current, prompt.status) && !previewRef.current) {
      dispatch({ type: 'EDIT_ON', canEdit: true });
    }
    // 仅当 prompt id 变化时重置
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt?.id]);

  /* —— 外部 prompt rev 同步（保存后的 rev 已由 flush 更新） —— */
  useEffect(() => {
    const current = promptRef.current;
    if (!current) return;
    if (!dirtyRef.current && !conflictRef.current && revRef.current !== current.rev) {
      revRef.current = current.rev;
      resetLocalFromPrompt(current);
      dispatch({ type: 'SYNC_SERVER', rev: current.rev });
    }
  }, [prompt?.id, prompt?.rev, resetLocalFromPrompt]);

  /* —— 预览态进入/退出（与 URL v 同步） —— */
  useEffect(() => {
    if (!promptRef.current) return;
    if (previewActive) {
      clearTimers();
      dispatch({ type: 'ENTER_PREVIEW' });
    } else {
      dispatch({ type: 'EXIT_PREVIEW' });
    }
  }, [previewActive, prompt?.id, clearTimers]);

  const performSaveLoop = useCallback(
    async (startRev: number): Promise<FlushOutcome> => {
      const currentPrompt = promptRef.current;
      if (!currentPrompt) return { ok: true, rev: startRev, blocks: [] };
      let rev = startRev;
      let lastBlocks = sanitizeBlocksForSave(blocksRef.current);

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const blocksToSend = sanitizeBlocksForSave(blocksRef.current);
        const limitMessages = templateLimitMessages(
          render(blocksToSend as Parameters<typeof render>[0]),
          blocksToSend,
        );
        if (limitMessages.length > 0) {
          const message = limitMessages[0];
          setSaveError(message);
          return { ok: false, reason: 'limit', message };
        }

        dispatch({ type: 'SAVE_START' });
        setSaveError(null);

        try {
          const updated = await patchPromptRemote(currentPrompt.id, { rev, blocks: blocksToSend });
          lastBlocks = blocksToSend;
          rev = updated.rev;
          revRef.current = updated.rev;
          queryClient.setQueryData(promptQueryOptions(currentPrompt.id).queryKey, updated);
          patchCachedPrompt(queryClient, workspaceId, currentPrompt.id, {
            rev: updated.rev,
            title: updated.title,
            description: updated.description,
            tags: updated.tags,
            sortOrder: updated.sortOrder,
            updatedAt: updated.updatedAt ?? new Date().toISOString(),
          });

          const stillDirty = blocksSignature(blocksRef.current) !== blocksSignature(blocksToSend);
          dirtyRef.current = stillDirty;
          conflictRef.current = false;
          retryCountRef.current = 0;
          dispatch({
            type: 'SAVE_SUCCESS',
            rev: updated.rev,
            savedAt: Date.now(),
            dirty: stillDirty,
          });
          if (!stillDirty) break;
        } catch (error) {
          const apiError = error instanceof ApiClientError ? error : null;
          if (apiError?.status === 409 || apiError?.code === 'REV_CONFLICT') {
            conflictRef.current = true;
            dispatch({ type: 'SAVE_CONFLICT' });
            setSaveError(null);
            return {
              ok: false,
              reason: 'conflict',
              message: '模板已在其他标签页更新，未保存本次改动',
            };
          }
          dispatch({ type: 'SAVE_ERROR' });
          if (apiError?.status === 401 || apiError?.code === 'UNAUTHENTICATED') {
            const message = '登录已过期，草稿已保存在本地';
            setSaveError(message);
            return { ok: false, reason: 'unauthorized', message };
          }
          if (apiError?.status === 413) {
            const message = apiErrorMessage(error);
            setSaveError(message);
            return { ok: false, reason: 'limit', message };
          }
          if (apiError && apiError.status >= 400 && apiError.status < 500) {
            const message = apiErrorMessage(error);
            setSaveError(message);
            return { ok: false, reason: 'validation', message };
          }
          const isNetwork = !apiError || apiError.code === 'NETWORK_ERROR' || apiError.status === 0;
          const message = isNetwork ? '网络异常，保存失败（将自动重试）' : apiErrorMessage(error);
          setSaveError(message);
          retryCountRef.current += 1;
          if (retryCountRef.current <= 3) {
            const delay = 1000 * 2 ** (retryCountRef.current - 1);
            clearRetry();
            retryTimerRef.current = window.setTimeout(() => {
              retryTimerRef.current = null;
              void flushRef.current();
            }, delay);
          }
          return { ok: false, reason: isNetwork ? 'network' : 'error', message };
        }
      }

      return { ok: true, rev, blocks: lastBlocks };
    },
    [clearRetry, queryClient, workspaceId],
  );

  const flush = useCallback(async (): Promise<FlushOutcome> => {
    const currentPrompt = promptRef.current;
    if (!currentPrompt) return { ok: true, rev: 0, blocks: [] };
    clearTimers();
    if (savingPromiseRef.current) {
      const existing = await savingPromiseRef.current;
      if (!existing.ok) return existing;
      if (!dirtyRef.current) return existing;
    }
    if (conflictRef.current) {
      return { ok: false, reason: 'conflict', message: '请先处理版本冲突' };
    }
    if (!dirtyRef.current) {
      return { ok: true, rev: revRef.current, blocks: blocksRef.current };
    }
    const promise = performSaveLoop(revRef.current);
    savingPromiseRef.current = promise;
    try {
      return await promise;
    } finally {
      if (savingPromiseRef.current === promise) savingPromiseRef.current = null;
    }
  }, [clearTimers, performSaveLoop]);

  flushRef.current = flush;

  const isDirty = useCallback(() => dirtyRef.current, []);

  const scheduleSave = useCallback(
    (delay: number) => {
      clearDebounce();
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void flushRef.current();
      }, delay);
    },
    [clearDebounce],
  );

  const markChanged = useCallback(() => {
    dirtyRef.current = true;
    retryCountRef.current = 0;
    clearRetry();
    dispatch({ type: 'CHANGE' });
    scheduleSave(600);
  }, [clearRetry, scheduleSave]);

  const applyBlocks = useCallback(
    (updater: (blocks: PromptBlock[]) => PromptBlock[]) => {
      const next = updater(blocksRef.current);
      blocksRef.current = next;
      setDraftBlocks(next);
      markChanged();
    },
    [markChanged],
  );

  const updateTextBlock = useCallback(
    (blockId: string, text: string) => {
      applyBlocks((blocks) =>
        blocks.map((block) =>
          block.type === 'text' && (block.id ?? '') === blockId ? { ...block, text } : block,
        ),
      );
    },
    [applyBlocks],
  );

  const updateBlankMeta = useCallback(
    (key: string, patch: BlankMetaPatch) => {
      applyBlocks((blocks) =>
        blocks.map((block) => {
          if (block.type !== 'blank' || block.key !== key) return block;
          const next = { ...block };
          if (patch.label !== undefined) next.label = patch.label;
          if (patch.hint !== undefined) next.hint = patch.hint;
          if (patch.input !== undefined) {
            next.input = patch.input;
            if (patch.input === 'long' && next.maxLength === 200) next.maxLength = 4000;
            if (patch.input === 'short' && next.maxLength === 4000) next.maxLength = 200;
          }
          if (patch.options !== undefined) next.options = patch.options;
          return next;
        }),
      );
    },
    [applyBlocks],
  );

  const insertBlock = useCallback(
    (anchor: InsertAnchor, kind: InsertBlockKind): string | null => {
      if (!canEditRef.current) return null;
      const current = blocksRef.current;
      if (current.length >= LIMITS.blocks) {
        pushToast(`Block 数量已达 ${LIMITS.blocks} 个上限`, 'error');
        return null;
      }
      if (
        kind === 'blank' &&
        current.filter((block) => block.type === 'blank').length >= LIMITS.blanks
      ) {
        pushToast(`空位数量已达 ${LIMITS.blanks} 个上限`, 'error');
        return null;
      }
      const id = makeClientBlockId();
      const created = createInsertBlock(kind, id, current);
      const at = resolveInsertIndex(current, anchor);
      applyBlocks((blocks) => insertBlockAt(blocks, at, created));
      return id;
    },
    [applyBlocks],
  );

  const removeBlock = useCallback(
    (blockId: string) => {
      if (!blocksRef.current.some((block) => block.id === blockId)) return;
      applyBlocks((blocks) => removeBlockById(blocks, blockId));
    },
    [applyBlocks],
  );

  const setValue = useCallback(
    (key: string, value: string) => {
      const currentPrompt = promptRef.current;
      if (!currentPrompt) return;
      setDraftValue(currentPrompt.id, userId, key, value);
    },
    [setDraftValue, userId],
  );

  const toggleEditMode = useCallback(async () => {
    const currentPrompt = promptRef.current;
    if (!currentPrompt) return;
    if (!canToggleEditMode(canEditRef.current, currentPrompt.status)) return;
    if (previewRef.current) return;
    const current = stateRef.current;
    if (current.mode === 'FILL') {
      if (!dirtyRef.current) resetLocalFromPrompt(currentPrompt);
      setSaveError(null);
      dispatch({ type: 'EDIT_ON', canEdit: true });
      setEditModePreference(currentPrompt.id, true);
      return;
    }
    if (current.mode === 'EDIT' || current.mode === 'SAVING') {
      if (dirtyRef.current) {
        const outcome = await flushRef.current();
        if (!outcome.ok) {
          pushToast(outcome.message ?? '保存失败，请重试', 'error');
          return;
        }
      }
      dispatch({ type: 'EDIT_OFF' });
      setEditModePreference(currentPrompt.id, false);
    }
  }, [resetLocalFromPrompt, setEditModePreference]);

  const loadLatest = useCallback(async (): Promise<boolean> => {
    const currentPrompt = promptRef.current;
    if (!currentPrompt) return false;
    try {
      const latest = await fetchPrompt(currentPrompt.id);
      clearTimers();
      retryCountRef.current = 0;
      queryClient.setQueryData(promptQueryOptions(currentPrompt.id).queryKey, latest);
      patchCachedPrompt(queryClient, workspaceId, currentPrompt.id, {
        rev: latest.rev,
        title: latest.title,
        description: latest.description,
        tags: latest.tags,
        sortOrder: latest.sortOrder,
        updatedAt: latest.updatedAt ?? new Date().toISOString(),
      });
      resetLocalFromPrompt(latest);
      dirtyRef.current = false;
      conflictRef.current = false;
      dispatch({ type: 'LOAD_LATEST', rev: latest.rev });
      return true;
    } catch (error) {
      pushToast(apiErrorMessage(error), 'error');
      return false;
    }
  }, [clearTimers, queryClient, resetLocalFromPrompt, workspaceId]);

  const discardLocal = useCallback(async () => {
    const currentPrompt = promptRef.current;
    if (!currentPrompt) return;
    clearTimers();
    try {
      const latest = await fetchPrompt(currentPrompt.id);
      queryClient.setQueryData(promptQueryOptions(currentPrompt.id).queryKey, latest);
      resetLocalFromPrompt(latest);
    } catch {
      resetLocalFromPrompt(currentPrompt);
    }
    dirtyRef.current = false;
    conflictRef.current = false;
    dispatch({ type: 'DISCARD_LOCAL' });
  }, [clearTimers, queryClient, resetLocalFromPrompt]);

  const duplicateLocal = useCallback(async (): Promise<PromptDetail> => {
    const currentPrompt = promptRef.current;
    if (!currentPrompt) throw new Error('no prompt');
    const useDraft = stateRef.current.returnMode === 'EDIT';
    const blocks = useDraft ? sanitizeBlocksForSave(blocksRef.current) : undefined;
    const created = await duplicatePromptRemote(
      currentPrompt.id,
      useDraft && blocks ? { blocks } : {},
    );
    clearTimers();
    dirtyRef.current = false;
    conflictRef.current = false;
    dispatch({ type: 'DUPLICATE_RESOLVED' });
    return created;
  }, [clearTimers]);

  const markConflict = useCallback(() => {
    clearTimers();
    conflictRef.current = true;
    dispatch({ type: 'SAVE_CONFLICT' });
  }, [clearTimers]);

  const effectiveBlocks = useMemo(() => {
    if (!prompt) return [];
    const mode = state.mode;
    const useDraft =
      mode === 'EDIT' ||
      mode === 'SAVING' ||
      ((mode === 'CONFLICT' || mode === 'PREVIEW') && state.returnMode === 'EDIT');
    return useDraft ? draftBlocks : prompt.blocks;
  }, [prompt, state.mode, state.returnMode, draftBlocks]);

  /* —— 注册 flush 句柄供工作台切换/预览前调用 —— */
  useEffect(() => {
    if (!promptId) return;
    const unregister = registerEditorController({
      promptId,
      isDirty: () => dirtyRef.current,
      flush: () => flushRef.current(),
      toggleEdit: () => toggleEditMode(),
    });
    return unregister;
  }, [promptId, toggleEditMode]);

  useEffect(
    () => () => {
      clearTimers();
    },
    [clearTimers],
  );

  return {
    state,
    draftBlocks,
    values,
    warnings,
    saveError,
    saveStatus: saveStatusLabel(state),
    canToggle: Boolean(prompt && canToggleEditMode(canEdit, prompt.status)),
    isDirty,
    effectiveBlocks,
    toggleEditMode,
    updateTextBlock,
    updateBlankMeta,
    insertBlock,
    removeBlock,
    setValue,
    flush,
    loadLatest,
    duplicateLocal,
    discardLocal,
    markConflict,
  };
}
