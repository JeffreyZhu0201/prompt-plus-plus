'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import { pushToast } from '@/components/ui/toast';
import { ApiClientError, apiErrorMessage } from '@/lib/api/client';
import { LIMITS } from '@/lib/limits';
import { normalize, parse } from '@/lib/prompt/blocks';
import type { BlankMetaMap, BlockContent } from '@/lib/prompt/types';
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
import type { BlankInput, PromptBlock, PromptDetail } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

export type BlankMetaPatch = Partial<{
  label: string;
  hint: string;
  input: BlankInput;
  required: boolean;
  options: string[];
}>;

let clientBlockCounter = 0;

function makeClientBlockId(): string {
  clientBlockCounter += 1;
  return `c${Date.now().toString(36)}${clientBlockCounter.toString(36)}`.slice(0, 24);
}

export function metaFromBlocks(blocks: PromptBlock[]): BlankMetaMap {
  const meta: BlankMetaMap = {};
  for (const block of blocks) {
    if (block.type !== 'blank') continue;
    meta[block.key] = {
      label: block.label,
      ...(block.hint !== undefined ? { hint: block.hint } : {}),
      input: block.input,
      ...(block.options !== undefined ? { options: block.options } : {}),
      required: block.required,
      maxLength: block.maxLength ?? (block.input === 'long' ? 4000 : 200),
      ...(block.defaultValue !== undefined ? { defaultValue: block.defaultValue } : {}),
    };
  }
  return meta;
}

function sanitizeMeta(meta: BlankMetaMap): BlankMetaMap {
  const clean: BlankMetaMap = {};
  for (const [key, value] of Object.entries(meta)) {
    const label = value.label?.trim();
    clean[key] = {
      ...value,
      label: label ? Array.from(label).slice(0, LIMITS.blankLabel).join('') : key,
      ...(value.hint !== undefined
        ? { hint: Array.from(value.hint).slice(0, LIMITS.blankHint).join('') }
        : {}),
      ...(value.options !== undefined
        ? { options: value.options.slice(0, LIMITS.blankOptions) }
        : {}),
    };
  }
  return clean;
}

/** 内容层 → 存储层，尽量复用上一轮 block id，避免每次保存都换 id。 */
export function toBlocksReusing(content: BlockContent[], previous: PromptBlock[]): PromptBlock[] {
  const used = new Set<number>();
  return content.map((block, index) => {
    let match = -1;
    const atIndex = previous[index];
    if (
      atIndex &&
      !used.has(index) &&
      atIndex.type === block.type &&
      (block.type !== 'blank' || (atIndex.type === 'blank' && atIndex.key === block.key))
    ) {
      match = index;
    }
    if (match === -1) {
      for (let j = 0; j < previous.length; j += 1) {
        if (used.has(j)) continue;
        const candidate = previous[j];
        if (candidate.type !== block.type) continue;
        if (block.type === 'blank') {
          if (candidate.type === 'blank' && candidate.key === block.key) {
            match = j;
            break;
          }
        } else if (candidate.type === 'text' && candidate.text === block.text) {
          match = j;
          break;
        }
      }
    }
    if (match === -1) {
      for (let j = 0; j < previous.length; j += 1) {
        if (used.has(j)) continue;
        if (previous[j].type === block.type) {
          match = j;
          break;
        }
      }
    }
    if (match !== -1) used.add(match);
    const id = match !== -1 && previous[match].id ? previous[match].id! : makeClientBlockId();
    if (block.type === 'text') {
      return { id, type: 'text', text: block.text };
    }
    return { id, ...block } as Extract<PromptBlock, { type: 'blank' }>;
  });
}

export function deriveDraftBlocks(
  raw: string,
  meta: BlankMetaMap,
  previous: PromptBlock[],
): PromptBlock[] {
  const content = normalize(parse(raw, { meta: sanitizeMeta(meta) }));
  return toBlocksReusing(content, previous);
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

export type UsePromptEditorParams = {
  prompt: PromptDetail | undefined;
  workspaceId: string;
  userId: string;
  canEdit: boolean;
  previewActive: boolean;
};

export type PromptEditorApi = {
  state: EditorState;
  draftRaw: string;
  draftBlocks: PromptBlock[];
  metaMap: BlankMetaMap;
  values: Record<string, string>;
  warnings: string[];
  saveError: string | null;
  saveStatus: string;
  canToggle: boolean;
  isDirty: () => boolean;
  effectiveBlocks: PromptBlock[];
  toggleEditMode: () => Promise<void>;
  handleRawChange: (raw: string) => void;
  updateBlankMeta: (key: string, patch: BlankMetaPatch) => void;
  setComposing: (composing: boolean) => void;
  flush: () => Promise<FlushOutcome>;
  loadLatest: () => Promise<boolean>;
  duplicateLocal: () => Promise<PromptDetail>;
  discardLocal: () => Promise<void>;
  markConflict: () => void;
};

/**
 * 第 3 列编辑器会话（PLAN §3.4 / §3.5.3）：
 * - 编辑模式状态机（FILL / EDIT / SAVING / CONFLICT / PREVIEW）；
 * - 源码草稿（rawTemplate + 空位元数据）→ 稳定 blocks；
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
  const [draftRaw, setDraftRaw] = useState(prompt?.rawTemplate ?? '');
  const [metaMap, setMetaMap] = useState<BlankMetaMap>(() =>
    prompt ? metaFromBlocks(prompt.blocks) : {},
  );
  const [saveError, setSaveError] = useState<string | null>(null);

  const promptId = prompt?.id ?? null;
  const storeValues = useWorkbenchStore((s) => (promptId ? s.drafts[promptId] : undefined));
  const ensureDraftLoaded = useWorkbenchStore((s) => s.ensureDraftLoaded);
  const setEditModePreference = useWorkbenchStore((s) => s.setEditModePreference);
  const values = useMemo(() => storeValues ?? {}, [storeValues]);

  const promptRef = useRef(prompt);
  const stateRef = useRef(state);
  const rawRef = useRef(draftRaw);
  const metaRef = useRef(metaMap);
  const revRef = useRef(prompt?.rev ?? 1);
  const dirtyRef = useRef(false);
  const conflictRef = useRef(false);
  const canEditRef = useRef(canEdit);
  const previewRef = useRef(previewActive);
  const previousBlocksRef = useRef<PromptBlock[]>(prompt?.blocks ?? []);
  const debounceTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const savingPromiseRef = useRef<Promise<FlushOutcome> | null>(null);
  const composingRef = useRef(false);
  const flushRef = useRef<() => Promise<FlushOutcome>>(async () => ({
    ok: true,
    rev: 0,
    blocks: [],
  }));

  promptRef.current = prompt;
  stateRef.current = state;
  rawRef.current = draftRaw;
  metaRef.current = metaMap;
  canEditRef.current = canEdit;
  previewRef.current = previewActive;

  const draftBlocks = useMemo(() => {
    if (!prompt) return [];
    const blocks = deriveDraftBlocks(draftRaw, metaMap, previousBlocksRef.current);
    previousBlocksRef.current = blocks;
    return blocks;
  }, [draftRaw, metaMap, prompt]);

  const blocksRef = useRef(draftBlocks);
  blocksRef.current = draftBlocks;

  const warnings = useMemo(
    () => templateLimitMessages(draftRaw, draftBlocks),
    [draftRaw, draftBlocks],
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
    previousBlocksRef.current = next.blocks;
    rawRef.current = next.rawTemplate;
    const meta = metaFromBlocks(next.blocks);
    metaRef.current = meta;
    revRef.current = next.rev;
    setDraftRaw(next.rawTemplate);
    setMetaMap(meta);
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
      dispatch({ type: 'SYNC_SERVER', rev: current.rev });
      if (stateRef.current.mode === 'FILL') {
        previousBlocksRef.current = current.blocks;
      }
    }
  }, [prompt?.id, prompt?.rev]);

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
      let lastBlocks = blocksRef.current;

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const blocksToSend = deriveDraftBlocks(
          rawRef.current,
          metaRef.current,
          previousBlocksRef.current,
        );
        const limitMessages = templateLimitMessages(rawRef.current, blocksToSend);
        if (limitMessages.length > 0) {
          const message = limitMessages[0];
          setSaveError(message);
          return { ok: false, reason: 'limit', message };
        }

        dispatch({ type: 'SAVE_START' });
        setSaveError(null);

        try {
          const updated = await patchPromptRemote(currentPrompt.id, { rev, blocks: blocksToSend });
          previousBlocksRef.current = blocksToSend;
          lastBlocks = blocksToSend;
          rev = updated.rev;
          revRef.current = updated.rev;
          queryClient.setQueryData(promptQueryOptions(currentPrompt.id).queryKey, updated);
          patchCachedPrompt(queryClient, workspaceId, currentPrompt.id, {
            rev: updated.rev,
            title: updated.title,
            description: updated.description,
            tags: updated.tags,
            updatedAt: updated.updatedAt ?? new Date().toISOString(),
          });

          const latestBlocks = deriveDraftBlocks(rawRef.current, metaRef.current, blocksToSend);
          const stillDirty =
            JSON.stringify(stripBlockIds(latestBlocks)) !==
            JSON.stringify(stripBlockIds(blocksToSend));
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
          if (retryCountRef.current <= 3 && !composingRef.current) {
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
    if (!composingRef.current) scheduleSave(600);
  }, [clearRetry, scheduleSave]);

  const handleRawChange = useCallback(
    (raw: string) => {
      rawRef.current = raw;
      setDraftRaw(raw);
      markChanged();
    },
    [markChanged],
  );

  const updateBlankMeta = useCallback(
    (key: string, patch: BlankMetaPatch) => {
      const base =
        metaRef.current[key] ??
        (() => {
          const block = draftBlocks.find(
            (item): item is Extract<PromptBlock, { type: 'blank' }> =>
              item.type === 'blank' && item.key === key,
          );
          return block
            ? {
                label: block.label,
                hint: block.hint,
                input: block.input,
                options: block.options,
                required: block.required,
                maxLength: block.maxLength,
                defaultValue: block.defaultValue,
              }
            : { label: key, input: 'short' as const, required: true, maxLength: 200 };
        })();
      const merged = { ...base, ...patch } as BlankMetaMap[string];
      if (patch.hint !== undefined && patch.hint.length === 0) {
        // 允许清空 hint
        merged.hint = '';
      }
      const next = { ...metaRef.current, [key]: merged };
      metaRef.current = next;
      setMetaMap(next);
      markChanged();
    },
    [draftBlocks, markChanged],
  );

  const setComposing = useCallback(
    (composing: boolean) => {
      composingRef.current = composing;
      if (composing) {
        clearTimers();
      } else if (dirtyRef.current) {
        scheduleSave(600);
      }
    },
    [clearTimers, scheduleSave],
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
      dirtyRef.current = false;
      conflictRef.current = false;
      dispatch({ type: 'DISCARD_LOCAL' });
    } catch {
      resetLocalFromPrompt(currentPrompt);
      dirtyRef.current = false;
      conflictRef.current = false;
      dispatch({ type: 'DISCARD_LOCAL' });
    }
  }, [clearTimers, queryClient, resetLocalFromPrompt]);

  const duplicateLocal = useCallback(async (): Promise<PromptDetail> => {
    const currentPrompt = promptRef.current;
    if (!currentPrompt) throw new Error('no prompt');
    const useDraft = stateRef.current.returnMode === 'EDIT';
    const blocks = useDraft
      ? deriveDraftBlocks(rawRef.current, metaRef.current, previousBlocksRef.current)
      : undefined;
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
    draftRaw,
    draftBlocks,
    metaMap,
    values,
    warnings,
    saveError,
    saveStatus: saveStatusLabel(state),
    canToggle: Boolean(prompt && canToggleEditMode(canEdit, prompt.status)),
    isDirty,
    effectiveBlocks,
    toggleEditMode,
    handleRawChange,
    updateBlankMeta,
    setComposing,
    flush,
    loadLatest,
    duplicateLocal,
    discardLocal,
    markConflict,
  };
}

function stripBlockIds(blocks: PromptBlock[]): unknown[] {
  return blocks.map((block) => {
    if (block.type === 'text') return { type: 'text', text: block.text };
    const { id: _id, ...rest } = block;
    return rest;
  });
}
