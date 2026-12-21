'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { ActionBar, type CopyActionState } from '@/components/workbench/action-bar';
import { BlankChecklist, type BlankChecklistItem } from '@/components/workbench/blank-checklist';
import { BlankPopover, type BlankPopoverMeta } from '@/components/workbench/blank-popover';
import { ConflictBanner } from '@/components/workbench/conflict-banner';
import { FillDocument } from '@/components/workbench/fill-document';
import { usePromptEditor, type BlankMetaPatch } from '@/components/workbench/use-prompt-editor';
import { ErrorPanel, Skeleton } from '@/components/ui/feedback';
import { EmptyState } from '@/components/ui/feedback';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage } from '@/lib/api/client';
import { LIMITS } from '@/lib/limits';
import { patchCachedPrompt, promptQueryOptions, versionsQueryOptions } from '@/lib/query/client';
import { writeClipboardText, type ClipboardFailureReason } from '@/lib/workbench/clipboard';
import { runCopyOnly, runSaveAndCopy } from '@/lib/workbench/copy-actions';
import { postCopyRemote } from '@/lib/workbench/copy-client';
import { enqueueOutboxEntry } from '@/lib/workbench/outbox';
import { categoryIndex } from '@/lib/workbench/category-tree';
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/workbench/format';
import type {
  CategoryNode,
  PromptBlock,
  PromptDetail,
  PromptSummary,
  VersionListResponse,
  VersionSummary,
} from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

const SourceEditor = dynamic(
  () => import('@/components/workbench/source-editor').then((mod) => mod.SourceEditor),
  {
    ssr: false,
    loading: () => (
      <div className="source-editor source-editor--loading" role="status">
        正在载入源码编辑器…
      </div>
    ),
  },
);

const VersionPreview = dynamic(
  () => import('@/components/workbench/version-preview').then((mod) => mod.VersionPreview),
  {
    ssr: false,
    loading: () => (
      <>
        <div className="preview-banner" role="status">
          <span className="preview-banner__text">正在加载快照…</span>
        </div>
        <div className="column-body column-body--editor preview-body">
          <div className="editor-doc editor-skeleton" role="status" aria-label="正在加载快照">
            <Skeleton className="editor-skeleton__title" />
            <Skeleton className="editor-skeleton__meta" />
            <div className="editor-skeleton__lines">
              {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="skeleton-row__line" />
              ))}
            </div>
          </div>
        </div>
      </>
    ),
  },
);

const CopyFallbackDialog = dynamic(
  () => import('@/components/workbench/copy-fallback-dialog').then((mod) => mod.CopyFallbackDialog),
  { ssr: false },
);

type EditorBodyProps = {
  promptId: string | null;
  userId: string;
  workspaceId: string;
  canEdit: boolean;
  categories: CategoryNode[];
  selectedCategoryId: string | null;
  previewVersionId?: string | null;
  onPreviewExit?: () => void;
  onPromptDuplicated?: (prompt: PromptDetail) => void;
};

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * 第 3 列：详情 / 填写态 / 编辑态 / 版本预览（PLAN §3.3–§3.5 / §6.3）。
 *
 * - 编辑模式 OFF（FILL）：固定模板锁定，只编辑空位值；
 * - 编辑模式 ON（EDIT）：CodeMirror 6 动态加载（不进入首屏 bundle），
 *   token 高亮 `{{key}}`、元数据浮层、空位清单、600ms 防抖自动保存（rev 乐观锁）；
 * - 预览态（URL `v`）：整列替换为只读快照（VersionPreview），隐藏两个复制按钮；
 * - 底部操作条：仅复制（纯本地）/ 存档并复制（保存 → 剪贴板 → POST /copies → outbox）。
 */
export function EditorBody({
  promptId,
  userId,
  workspaceId,
  canEdit,
  categories,
  selectedCategoryId,
  previewVersionId = null,
  onPreviewExit,
  onPromptDuplicated,
}: EditorBodyProps) {
  const queryClient = useQueryClient();
  const query = useQuery({
    ...promptQueryOptions(promptId ?? ''),
    enabled: Boolean(promptId),
  });
  const openPromptDialog = useWorkbenchStore((state) => state.openPromptDialog);
  const highlightVersionNow = useWorkbenchStore((state) => state.highlightVersionNow);

  const prompt = promptId ? query.data : undefined;
  const previewActive = Boolean(previewVersionId) && Boolean(promptId);

  const editor = usePromptEditor({
    prompt,
    workspaceId,
    userId,
    canEdit,
    previewActive,
  });

  const [missingKeys, setMissingKeys] = useState<string[]>([]);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [popover, setPopover] = useState<{
    key: string;
    anchor: { top: number; left: number };
  } | null>(null);
  const [fallback, setFallback] = useState<{
    text: string;
    reason: ClipboardFailureReason;
  } | null>(null);
  const [copyOnlyState, setCopyOnlyState] = useState<CopyActionState>('idle');
  const [saveState, setSaveState] = useState<CopyActionState>('idle');
  const [announce, setAnnounce] = useState('');
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [conflictBusy, setConflictBusy] = useState<'load' | 'duplicate' | null>(null);

  const sourceWrapRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const flashTimersRef = useRef<Record<string, number>>({});
  const actionsRef = useRef({
    copyOnly: () => {},
    saveAndCopy: () => {},
    toggleEdit: () => {},
    flushNow: () => {},
    editorState: editor.state,
  });

  /* —— 切换提示词时重置本地 UI 状态 —— */
  useEffect(() => {
    setMissingKeys([]);
    setChecklistOpen(false);
    setPopover(null);
    setFallback(null);
    setCopyOnlyState('idle');
    setSaveState('idle');
    setAnnounce('');
    setCooldownUntil(null);
    setCooldownSeconds(0);
    setConflictBusy(null);
    for (const timer of Object.values(flashTimersRef.current)) window.clearTimeout(timer);
    flashTimersRef.current = {};
  }, [promptId]);

  useEffect(
    () => () => {
      for (const timer of Object.values(flashTimersRef.current)) window.clearTimeout(timer);
    },
    [],
  );

  /* —— 429 冷却倒计时 —— */
  useEffect(() => {
    if (!cooldownUntil) {
      setCooldownSeconds(0);
      return;
    }
    const tick = () => {
      const remain = Math.ceil((cooldownUntil - Date.now()) / 1000);
      if (remain <= 0) {
        setCooldownUntil(null);
        setCooldownSeconds(0);
      } else {
        setCooldownSeconds(remain);
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  /* —— outbox 同步完成：清除「存档待同步」按钮态 —— */
  useEffect(() => {
    const onSynced = (event: Event) => {
      const detail = (event as CustomEvent<{ promptIds?: string[] }>).detail;
      if (!promptId || !detail?.promptIds?.includes(promptId)) return;
      setSaveState((prev) => (prev === 'pending' ? 'idle' : prev));
    };
    window.addEventListener('pp:outbox-synced', onSynced);
    return () => window.removeEventListener('pp:outbox-synced', onSynced);
  }, [promptId]);

  /* —— 已填写的必填项从错误列表中移除 —— */
  useEffect(() => {
    if (missingKeys.length === 0) return;
    const remaining = missingKeys.filter((key) => {
      const value = editor.values[key];
      return !(typeof value === 'string' && value.trim().length > 0);
    });
    if (remaining.length !== missingKeys.length) setMissingKeys(remaining);
  }, [editor.values, missingKeys]);

  /* —— 源码中 key 被删除时关闭浮层 —— */
  useEffect(() => {
    if (!popover) return;
    const exists = editor.draftBlocks.some(
      (block) => block.type === 'blank' && block.key === popover.key,
    );
    if (!exists) setPopover(null);
  }, [popover, editor.draftBlocks]);

  const catIndex = useMemo(() => categoryIndex(categories), [categories]);
  const categoryName = prompt ? (catIndex.get(prompt.categoryId)?.node.name ?? '未分类') : null;

  const machine = editor.state;
  const effectiveMode = machine.mode === 'PREVIEW' ? machine.returnMode : machine.mode;
  const isEditView =
    effectiveMode === 'EDIT' ||
    effectiveMode === 'SAVING' ||
    (effectiveMode === 'CONFLICT' && machine.returnMode === 'EDIT');

  const checklistItems = useMemo<BlankChecklistItem[]>(() => {
    const order: string[] = [];
    const info = new Map<
      string,
      {
        label: string;
        input: BlankChecklistItem['input'];
        required: boolean;
        defaultValue?: string;
        occurrences: number;
      }
    >();
    for (const block of editor.draftBlocks) {
      if (block.type !== 'blank') continue;
      const existing = info.get(block.key);
      if (existing) {
        existing.occurrences += 1;
      } else {
        info.set(block.key, {
          label: block.label,
          input: block.input,
          required: block.required,
          defaultValue: block.defaultValue,
          occurrences: 1,
        });
        order.push(block.key);
      }
    }
    return order.map((key) => {
      const item = info.get(key)!;
      const value = Object.prototype.hasOwnProperty.call(editor.values, key)
        ? (editor.values[key] ?? '')
        : (item.defaultValue ?? '');
      return {
        key,
        label: item.label,
        input: item.input,
        required: item.required,
        value,
        missing: missingKeys.includes(key) && item.required && value.trim().length === 0,
        occurrences: item.occurrences,
      };
    });
  }, [editor.draftBlocks, editor.values, missingKeys]);

  function popoverMeta(key: string): BlankPopoverMeta {
    const block = [...editor.draftBlocks]
      .reverse()
      .find(
        (item): item is Extract<PromptBlock, { type: 'blank' }> =>
          item.type === 'blank' && item.key === key,
      );
    if (block) {
      return {
        label: block.label,
        hint: block.hint,
        input: block.input,
        required: block.required,
        options: block.options,
      };
    }
    return { label: key, input: 'short', required: true };
  }

  function flash(
    key: 'only' | 'save',
    value: CopyActionState,
    setter: (value: CopyActionState) => void,
  ) {
    const existing = flashTimersRef.current[key];
    if (existing) window.clearTimeout(existing);
    setter(value);
    if (value === 'copied' || value === 'failed') {
      flashTimersRef.current[key] = window.setTimeout(() => {
        setter('idle');
        delete flashTimersRef.current[key];
      }, 1600);
    }
  }

  function focusFirstMissing(key: string) {
    window.setTimeout(() => {
      const root = bodyRef.current;
      if (!root) return;
      const selector = `[data-blank-key="${key}"], [data-checklist-key="${key}"]`;
      const element = root.querySelector<HTMLElement>(selector);
      if (!element) return;
      element.focus();
      element.scrollIntoView?.({ block: 'center' });
    }, 0);
  }

  function showMissing(missing: string[]) {
    setMissingKeys(missing);
    if (isEditView) setChecklistOpen(true);
    const message = `还有 ${missing.length} 个必填项未填写`;
    pushToast(message, 'error');
    setAnnounce(message);
    if (missing[0]) focusFirstMissing(missing[0]);
  }

  function openPopoverAt(key: string, anchor: { top: number; left: number }) {
    const width = sourceWrapRef.current?.clientWidth ?? 560;
    const left = Math.max(0, Math.min(anchor.left, Math.max(0, width - 296)));
    setPopover({ key, anchor: { top: anchor.top, left } });
  }

  function handleTokenClick(key: string, anchor: { top: number; left: number }) {
    openPopoverAt(key, anchor);
  }

  function handleChecklistEdit(key: string, viewportAnchor: { top: number; left: number }) {
    const rect = sourceWrapRef.current?.getBoundingClientRect();
    if (!rect) {
      openPopoverAt(key, { top: 8, left: 0 });
      return;
    }
    openPopoverAt(key, {
      top: Math.max(8, viewportAnchor.top - rect.top + 4),
      left: Math.max(0, viewportAnchor.left - rect.left),
    });
  }

  function handlePopoverChange(patch: BlankMetaPatch) {
    if (!popover) return;
    editor.updateBlankMeta(popover.key, patch);
  }

  async function handleCopyOnly() {
    if (!prompt || previewActive) return;
    if (cooldownUntil && Date.now() < cooldownUntil) return;

    const result = await runCopyOnly({
      blocks: editor.effectiveBlocks,
      values: editor.values,
      clipboard: (text) => writeClipboardText(text),
    });

    if (result.stage === 'missing') {
      showMissing(result.missing);
      return;
    }
    if (result.stage === 'limit') {
      pushToast(result.message, 'error');
      setAnnounce(result.message);
      return;
    }
    if (result.clipboard.ok) {
      setMissingKeys([]);
      flash('only', 'copied', setCopyOnlyState);
      pushToast('已复制（本次未建档）', 'success');
      setAnnounce('已复制（本次未建档）');
    } else {
      flash('only', 'failed', setCopyOnlyState);
      setFallback({ text: result.compiledText, reason: result.clipboard.reason });
      setAnnounce('复制失败，已打开手动复制');
    }
  }

  async function handleSaveAndCopy() {
    if (!prompt || previewActive) return;
    if (cooldownUntil && Date.now() < cooldownUntil) return;
    if (saveState === 'busy') return;
    if (editor.state.mode === 'CONFLICT') {
      pushToast('请先处理版本冲突', 'error');
      return;
    }

    setSaveState('busy');
    setAnnounce('正在存档并复制');

    const editDirty = editor.isDirty() && editor.state.mode !== 'FILL';
    const result = await runSaveAndCopy({
      promptId: prompt.id,
      rev: editor.state.rev,
      blocks: editor.effectiveBlocks,
      values: editor.values,
      editDirty,
      flush: editor.flush,
      clipboard: (text) => writeClipboardText(text),
      postCopy: (payload) => postCopyRemote(prompt.id, payload),
      enqueueOutbox: (entry) => {
        enqueueOutboxEntry(safeLocalStorage(), userId, {
          ...entry,
          id: entry.clientRequestId,
          workspaceId,
          now: Date.now(),
        });
        window.dispatchEvent(new Event('pp:outbox-changed'));
      },
    });

    const copiedOk = result.clipboard?.ok ?? false;
    if (result.clipboard && !result.clipboard.ok && result.compiledText !== undefined) {
      setFallback({ text: result.compiledText, reason: result.clipboard.reason });
    }

    if (result.stage === 'missing') {
      setSaveState('idle');
      showMissing(result.missing ?? []);
      return;
    }
    if (result.stage === 'limit') {
      setSaveState('idle');
      const message = result.message ?? '内容超出上限';
      pushToast(message, 'error');
      setAnnounce(message);
      return;
    }
    if (result.stage === 'flush_failed') {
      setSaveState('idle');
      const message = result.failure?.message ?? result.message ?? '保存失败，请重试';
      pushToast(message, 'error');
      setAnnounce(message);
      return;
    }

    if (result.pending) {
      setSaveState('pending');
      const message = copiedOk ? '已复制，存档待同步' : '存档待同步，请手动复制文本';
      pushToast(message, copiedOk ? 'info' : 'error');
      setAnnounce(message);
      return;
    }

    if (result.failure) {
      const failure = result.failure;
      if (failure.kind === 'conflict') {
        editor.markConflict();
        pushToast(failure.message, 'error');
        setAnnounce(failure.message);
        flash('save', 'failed', setSaveState);
        return;
      }
      if (failure.kind === 'rate_limited') {
        const seconds = result.retryAfterSeconds ?? 60;
        setCooldownUntil(Date.now() + seconds * 1000);
        pushToast(failure.message, 'error');
        setAnnounce(failure.message);
        setSaveState('idle');
        return;
      }
      pushToast(failure.message, 'error');
      setAnnounce(failure.message);
      flash('save', 'failed', setSaveState);
      return;
    }

    if (result.saved) {
      const body = result.saved.body;
      setMissingKeys([]);
      const patch: Partial<PromptSummary> = {
        copyCount: body.copyCount,
        lastCopiedAt: new Date().toISOString(),
      };
      if (!body.deduped) patch.lastVersionNo = body.version.versionNo;
      patchCachedPrompt(queryClient, workspaceId, prompt.id, patch);

      const versionsKey = versionsQueryOptions(prompt.id).queryKey;
      if (body.deduped) {
        queryClient.setQueryData<VersionListResponse>(versionsKey, (old) =>
          old
            ? {
                ...old,
                items: old.items.map((item) =>
                  item.id === body.version.id
                    ? { ...item, useCount: (item.useCount ?? 0) + 1 }
                    : item,
                ),
              }
            : old,
        );
      } else {
        const summary: VersionSummary = {
          id: body.version.id,
          templateId: prompt.id,
          versionNo: body.version.versionNo,
          charCount: body.version.charCount,
          useCount: 0,
          createdAt: body.version.createdAt,
          createdBy: userId,
        };
        queryClient.setQueryData<VersionListResponse>(versionsKey, (old) =>
          old
            ? {
                ...old,
                items: [summary, ...old.items.filter((item) => item.id !== summary.id)],
              }
            : old,
        );
        highlightVersionNow(prompt.id, summary.id);
      }
      void queryClient.invalidateQueries({ queryKey: versionsKey, exact: true });

      flash('save', copiedOk ? 'copied' : 'failed', setSaveState);
      if (body.deduped) {
        const message = `与 V${body.dedupeOfVersionNo ?? body.version.versionNo} 内容相同，已记录一次使用`;
        pushToast(
          copiedOk ? message : `${message}；自动复制失败，请手动复制`,
          copiedOk ? 'success' : 'info',
        );
        setAnnounce(message);
      } else {
        const message = copiedOk
          ? `已存档为 V${body.version.versionNo}`
          : `已存档为 V${body.version.versionNo}；自动复制失败，请手动复制`;
        pushToast(message, copiedOk ? 'success' : 'info');
        setAnnounce(`已存档为 V${body.version.versionNo}`);
        if (body.softLimitReached) {
          pushToast(`版本数已达 ${LIMITS.versionsSoft}，建议删除旧版本`, 'info');
        }
      }
    }
  }

  async function handleConflictLoad() {
    if (conflictBusy) return;
    setConflictBusy('load');
    const ok = await editor.loadLatest();
    setConflictBusy(null);
    if (ok) {
      setMissingKeys([]);
      pushToast('已载入最新模板', 'success');
      setAnnounce('已载入最新模板');
    }
  }

  async function handleConflictDuplicate() {
    if (conflictBusy) return;
    setConflictBusy('duplicate');
    try {
      const created = await editor.duplicateLocal();
      pushToast(`已另存为副本「${created.title}」`, 'success');
      setAnnounce('已另存为副本');
      onPromptDuplicated?.(created);
    } catch (error) {
      pushToast(apiErrorMessage(error), 'error');
    } finally {
      setConflictBusy(null);
    }
  }

  async function handleConflictDiscard() {
    if (conflictBusy) return;
    await editor.discardLocal();
    setMissingKeys([]);
    pushToast('已放弃本地改动', 'info');
    setAnnounce('已放弃本地改动');
  }

  actionsRef.current = {
    copyOnly: () => void handleCopyOnly(),
    saveAndCopy: () => void handleSaveAndCopy(),
    toggleEdit: () => void editor.toggleEditMode(),
    flushNow: () => {
      void editor.flush().then((outcome) => {
        if (!outcome.ok) {
          pushToast(outcome.message ?? '保存失败，请重试', 'error');
        } else {
          pushToast('已保存', 'success');
          setAnnounce('已保存');
        }
      });
    },
    editorState: editor.state,
  };

  /* —— 编辑器快捷键（PLAN §3.7）：⌘E / ⌘S / ⌘Enter / ⌘Shift+Enter —— */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (!promptId || previewVersionId) return;
      if (useWorkbenchStore.getState().promptDialog) return;
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === 'enter') {
        event.preventDefault();
        if (event.shiftKey) actionsRef.current.copyOnly();
        else actionsRef.current.saveAndCopy();
        return;
      }
      if (key === 'e') {
        event.preventDefault();
        actionsRef.current.toggleEdit();
        return;
      }
      if (key === 's') {
        const mode = actionsRef.current.editorState.mode;
        if (mode === 'EDIT' || mode === 'SAVING') {
          event.preventDefault();
          actionsRef.current.flushNow();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [promptId, previewVersionId]);

  const toggleDisabled =
    !editor.canToggle || previewActive || machine.mode === 'CONFLICT' || !prompt;
  let toggleReason = '只读模板，无法修改固定指令';
  if (!prompt) toggleReason = '请先选择一个模板';
  else if (previewActive) toggleReason = '快照预览中，返回 latest 后可切换编辑模式';
  else if (machine.mode === 'CONFLICT') toggleReason = '请先处理版本冲突';
  const switchChecked =
    machine.mode === 'EDIT' ||
    machine.mode === 'SAVING' ||
    ((machine.mode === 'CONFLICT' || machine.mode === 'PREVIEW') && machine.returnMode === 'EDIT');

  const actionDisabled = !prompt || machine.mode === 'CONFLICT';
  const actionDisabledReason = !prompt
    ? '请先选择一个模板'
    : machine.mode === 'CONFLICT'
      ? '请先处理版本冲突'
      : undefined;
  const showPreview = previewActive && prompt;

  const setEditorHeader = useWorkbenchStore((state) => state.setEditorHeader);
  useEffect(() => {
    if (!prompt) return;
    setEditorHeader(prompt.id, {
      checked: switchChecked,
      disabled: toggleDisabled,
      disabledReason: toggleReason,
    });
  }, [prompt, switchChecked, toggleDisabled, toggleReason, setEditorHeader]);

  return (
    <>
      {showPreview ? (
        <VersionPreview
          prompt={prompt}
          versionId={previewVersionId as string}
          onExit={() => onPreviewExit?.()}
        />
      ) : (
        <>
          <div className="column-body column-body--editor" ref={bodyRef}>
            {!promptId ? (
              <EmptyState
                className="editor-empty"
                message="从左侧选一个提示词，或新建一个模板。"
                hint="选中模板后会在这里显示固定文本与空位。"
              >
                {canEdit && categories.length > 0 ? (
                  <button
                    type="button"
                    className="btn-line btn-line--sm"
                    onClick={() =>
                      openPromptDialog({ type: 'create', categoryId: selectedCategoryId })
                    }
                  >
                    新建模板
                  </button>
                ) : null}
              </EmptyState>
            ) : query.isPending ? (
              <div className="editor-doc editor-skeleton" role="status" aria-label="正在加载模板">
                <Skeleton className="editor-skeleton__title" />
                <Skeleton className="editor-skeleton__meta" />
                <div className="editor-skeleton__lines">
                  {Array.from({ length: 6 }, (_, index) => (
                    <Skeleton
                      key={index}
                      className={
                        index === 5
                          ? 'skeleton-row__line skeleton-row__line--short'
                          : 'skeleton-row__line'
                      }
                    />
                  ))}
                </div>
              </div>
            ) : query.isError && !query.data ? (
              <ErrorPanel
                title="模板加载失败"
                message={apiErrorMessage(query.error)}
                onRetry={() => void query.refetch()}
              />
            ) : prompt ? (
              <article className="editor-doc">
                <div className="editor-heading">
                  <div className="editor-heading__row">
                    <h1 className="type-title editor-title">{prompt.title}</h1>
                    {canEdit ? (
                      <div className="editor-heading__actions">
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => openPromptDialog({ type: 'edit', prompt })}
                        >
                          <Pencil size={14} strokeWidth={1.5} aria-hidden="true" />
                          编辑信息
                        </button>
                        <button
                          type="button"
                          className="ghost-btn ghost-btn--danger"
                          onClick={() => openPromptDialog({ type: 'delete', prompt })}
                        >
                          <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                          删除
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <p className="type-caption editor-subtitle">
                    <span>{categoryName}</span>
                    <span aria-hidden="true"> · </span>
                    <span>
                      更新于{' '}
                      <time
                        dateTime={prompt.updatedAt ?? undefined}
                        title={
                          prompt.updatedAt ? formatAbsoluteTime(prompt.updatedAt) : '更新时间未知'
                        }
                        suppressHydrationWarning
                      >
                        {formatRelativeTime(prompt.updatedAt)}
                      </time>
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>已复制 {prompt.copyCount} 次</span>
                  </p>
                  {prompt.description ? (
                    <p className="editor-desc type-body">{prompt.description}</p>
                  ) : null}
                  {prompt.tags.length > 0 ? (
                    <ul className="tag-list" aria-label="模板标签">
                      {prompt.tags.map((tag) => (
                        <li key={tag} className="tag-chip">
                          #{tag}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>

                {machine.mode === 'CONFLICT' ? (
                  <ConflictBanner
                    busy={conflictBusy}
                    onLoadLatest={() => void handleConflictLoad()}
                    onDuplicate={() => void handleConflictDuplicate()}
                    onDiscard={() => void handleConflictDiscard()}
                  />
                ) : null}

                {editor.saveError ? (
                  <p className="inline-error editor-save-error" role="alert">
                    {editor.saveError}
                  </p>
                ) : null}

                {isEditView ? (
                  <div className="editor-edit-area">
                    <div className="editor-edit-meta">
                      <span className="editor-edit-hint">
                        固定文本可编辑；源码中 {'{{key}}'} 为空位
                      </span>
                      {editor.saveStatus ? (
                        <span className="editor-save-status" role="status" aria-live="polite">
                          {editor.saveStatus}
                        </span>
                      ) : null}
                    </div>
                    {missingKeys.length > 0 ? (
                      <p className="inline-error" role="alert">
                        还有 {missingKeys.length} 个必填项未填写
                      </p>
                    ) : null}
                    <div className="editor-source-wrap" ref={sourceWrapRef}>
                      <SourceEditor
                        key={prompt.id}
                        value={editor.draftRaw}
                        onChange={editor.handleRawChange}
                        onTokenClick={handleTokenClick}
                        onCompositionChange={editor.setComposing}
                        ariaLabel={`${prompt.title} 源码编辑器`}
                      />
                      {popover ? (
                        <BlankPopover
                          open
                          anchor={popover.anchor}
                          keyName={popover.key}
                          meta={popoverMeta(popover.key)}
                          onChange={handlePopoverChange}
                          onClose={() => setPopover(null)}
                        />
                      ) : null}
                    </div>
                    <BlankChecklist
                      open={checklistOpen}
                      onToggle={() => setChecklistOpen((open) => !open)}
                      items={checklistItems}
                      warnings={editor.warnings}
                      onEdit={handleChecklistEdit}
                    />
                  </div>
                ) : (
                  <>
                    {missingKeys.length > 0 ? (
                      <p className="inline-error editor-missing-summary" role="alert">
                        还有 {missingKeys.length} 个必填项未填写
                      </p>
                    ) : null}
                    <FillDocument prompt={prompt} userId={userId} missingKeys={missingKeys} />
                  </>
                )}

                {query.isError ? (
                  <p className="inline-error editor-refresh-error" role="alert">
                    模板刷新失败：{apiErrorMessage(query.error)}
                  </p>
                ) : null}
              </article>
            ) : null}
          </div>

          <ActionBar
            disabled={actionDisabled}
            disabledReason={actionDisabledReason}
            copyOnlyState={copyOnlyState}
            saveState={saveState}
            cooldownSeconds={cooldownSeconds}
            onCopyOnly={() => void handleCopyOnly()}
            onSaveAndCopy={() => void handleSaveAndCopy()}
            announce={announce}
          />
        </>
      )}

      {fallback ? (
        <CopyFallbackDialog
          open
          text={fallback.text}
          reason={fallback.reason}
          onOpenChange={(open) => {
            if (!open) setFallback(null);
          }}
        />
      ) : null}
    </>
  );
}
