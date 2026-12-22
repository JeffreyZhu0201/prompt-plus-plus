'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { CopyFallbackDialog } from '@/components/workbench/copy-fallback-dialog';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { FillDocumentReadOnly } from '@/components/workbench/fill-document';
import { InlineEditor } from '@/components/workbench/inline-editor';
import type { BlankSettingsPatch } from '@/components/workbench/blank-settings-panel';
import { ErrorPanel, Skeleton } from '@/components/ui/feedback';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage, isApiClientError } from '@/lib/api/client';
import { queryKeys } from '@/lib/query/keys';
import { versionDetailQueryOptions } from '@/lib/query/client';
import { writeClipboardText, type ClipboardFailureReason } from '@/lib/workbench/clipboard';
import { patchVersionRemote } from '@/lib/workbench/copy-client';
import { formatAbsoluteTime } from '@/lib/workbench/format';
import { cloneDraftBlocks, sanitizeBlocksForSave } from '@/components/workbench/use-prompt-editor';
import type { PromptBlock, PromptDetail, VersionDetail } from '@/lib/workbench/types';

type VersionPreviewProps = {
  prompt: PromptDetail;
  versionId: string;
  canEdit?: boolean;
  userId?: string;
  workspaceId?: string;
  onExit: () => void;
};

type PendingLeave = { action: 'exit' | 'cancel' } | null;

function blocksSignature(blocks: PromptBlock[], values: Record<string, string>): string {
  return JSON.stringify({
    blocks: sanitizeBlocksForSave(blocks).map((block) => {
      if (block.type === 'text') return { type: 'text', text: block.text };
      const { id: _id, ...rest } = block;
      return rest;
    }),
    values,
  });
}

function patchBlankMeta(
  blocks: PromptBlock[],
  key: string,
  patch: BlankSettingsPatch,
): PromptBlock[] {
  return blocks.map((block) => {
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
  });
}

/**
 * 版本快照预览 / 编辑（PLAN §3.4.5 + 2026-12-22 优化，覆盖 Q-06「只读预览」）：
 * - 顶部横幅「正在查看 V{n} 快照 · 时间」+「返回 latest」；
 * - 只读态复用填写态版式（FillDocumentReadOnly），仅提供「复制此快照文本」；
 * - owner/editor 可「编辑快照」：行内编辑 blocks 与 values；
 *   保存 → PATCH /versions/:versionId（带 rev 乐观锁），只改该历史快照，
 *   不触碰模板/latest、不产生新版本；保存后刷新快照与版本列表缓存；
 * - 取消/离开时若有未保存修改，弹出确认，避免静默丢失。
 */
export function VersionPreview({
  prompt,
  versionId,
  canEdit = false,
  onExit,
}: VersionPreviewProps) {
  const queryClient = useQueryClient();
  const query = useQuery(versionDetailQueryOptions(prompt.id, versionId));
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [fallback, setFallback] = useState<{
    text: string;
    reason: ClipboardFailureReason;
  } | null>(null);
  const handledMissingRef = useRef<string | null>(null);
  const resetTimerRef = useRef<number | null>(null);

  const [editing, setEditing] = useState(false);
  const [draftBlocks, setDraftBlocks] = useState<PromptBlock[]>([]);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [baseline, setBaseline] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingLeave, setPendingLeave] = useState<PendingLeave>(null);

  const version = query.data;
  const dirty = editing && blocksSignature(draftBlocks, draftValues) !== baseline;

  useEffect(() => {
    if (!query.error) return;
    if (!isApiClientError(query.error) || query.error.status !== 404) return;
    if (handledMissingRef.current === versionId) return;
    handledMissingRef.current = versionId;
    pushToast('该版本已删除', 'error');
    onExit();
  }, [query.error, versionId, onExit]);

  useEffect(() => {
    setCopyState('idle');
    setEditing(false);
    setSaveError(null);
    setPendingLeave(null);
    setDraftBlocks([]);
    setDraftValues({});
  }, [versionId]);

  useEffect(
    () => () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    },
    [],
  );

  // 编辑快照时按 Esc：未保存先确认，否则退出编辑态（拦截 shell 的退出预览）
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (dirty) setPendingLeave({ action: 'cancel' });
      else {
        setEditing(false);
        setSaveError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [editing, dirty]);

  function beginEdit() {
    if (!version) return;
    const blocks = cloneDraftBlocks(version.blocks);
    const values = { ...version.values };
    setDraftBlocks(blocks);
    setDraftValues(values);
    setBaseline(blocksSignature(blocks, values));
    setSaveError(null);
    setEditing(true);
  }

  function requestLeave(action: 'exit' | 'cancel') {
    if (editing && dirty) {
      setPendingLeave({ action });
      return;
    }
    if (action === 'exit') {
      setEditing(false);
      onExit();
    } else {
      setEditing(false);
      setSaveError(null);
    }
  }

  function discardAndLeave() {
    const action = pendingLeave?.action;
    setPendingLeave(null);
    if (action === 'exit') {
      setEditing(false);
      onExit();
    } else {
      setEditing(false);
      setSaveError(null);
    }
  }

  async function saveSnapshot() {
    if (!version || saving) return;
    if (!dirty) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await patchVersionRemote(prompt.id, versionId, {
        rev: version.rev ?? 1,
        blocks: sanitizeBlocksForSave(draftBlocks),
        values: draftValues,
      });
      applySavedVersion(saved);
      pushToast(`已保存 V${saved.versionNo} 快照`, 'success');
    } catch (error) {
      const message = apiErrorMessage(error);
      setSaveError(message);
      pushToast(message, 'error');
    } finally {
      setSaving(false);
    }
  }

  function applySavedVersion(saved: VersionDetail) {
    queryClient.setQueryData(versionDetailQueryOptions(prompt.id, versionId).queryKey, saved);
    void queryClient.invalidateQueries({
      queryKey: queryKeys.versions(prompt.id),
      exact: true,
    });
    const blocks = cloneDraftBlocks(saved.blocks);
    const values = { ...saved.values };
    setDraftBlocks(blocks);
    setDraftValues(values);
    setBaseline(blocksSignature(blocks, values));
    setEditing(false);
  }

  const useSnapshotDraft = editing && version;
  const displayedBlocks = useSnapshotDraft ? draftBlocks : (version?.blocks ?? []);
  const displayedValues = useSnapshotDraft ? draftValues : (version?.values ?? {});

  async function copySnapshotText() {
    if (!query.data) return;
    const result = await writeClipboardText(query.data.compiledText);
    if (result.ok) {
      setCopyState('copied');
      pushToast('已复制快照文本（未建档）', 'success');
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = window.setTimeout(() => setCopyState('idle'), 1600);
    } else {
      setCopyState('failed');
      setFallback({ text: query.data.compiledText, reason: result.reason });
    }
  }

  const copyLabel =
    copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败' : '复制此快照文本';

  return (
    <>
      <div className="preview-banner">
        <span className="preview-banner__chip">{version ? `V${version.versionNo}` : '快照'}</span>
        <span className="preview-banner__text" role="status" aria-live="polite">
          {version
            ? editing
              ? `正在编辑 V${version.versionNo} 快照${dirty ? ' · 未保存' : ''}`
              : `正在查看 V${version.versionNo} 快照 · ${formatAbsoluteTime(version.createdAt)}`
            : '正在查看快照'}
        </span>
        <button type="button" className="preview-banner__back" onClick={() => requestLeave('exit')}>
          返回 latest
        </button>
      </div>

      <div className="column-body column-body--editor preview-body">
        {query.isPending ? (
          <div className="editor-doc editor-skeleton" role="status" aria-label="正在加载快照">
            <Skeleton className="editor-skeleton__title" />
            <Skeleton className="editor-skeleton__meta" />
            <div className="editor-skeleton__lines">
              {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="skeleton-row__line" />
              ))}
            </div>
          </div>
        ) : query.isError && !version ? (
          isApiClientError(query.error) && query.error.status === 404 ? null : (
            <ErrorPanel
              title="快照加载失败"
              message={apiErrorMessage(query.error)}
              onRetry={() => void query.refetch()}
            />
          )
        ) : version ? (
          <article
            className="editor-doc preview-doc"
            aria-label={
              editing ? `编辑 V${version.versionNo} 快照` : `V${version.versionNo} 只读快照`
            }
          >
            <div className="preview-heading">
              <div className="preview-heading__row">
                <h1 className="type-title editor-title">{prompt.title}</h1>
                <span className="tag-chip preview-version-chip">V{version.versionNo}</span>
                {editing ? <span className="tag-chip">编辑中</span> : null}
              </div>
              <p className="type-caption editor-subtitle">
                {editing ? '编辑快照' : '只读快照'} · {version.charCount} 字符 ·{' '}
                <time dateTime={version.createdAt ?? undefined}>
                  {formatAbsoluteTime(version.createdAt)}
                </time>
              </p>
            </div>

            {saveError ? (
              <p className="inline-error preview-save-error" role="alert">
                {saveError}
              </p>
            ) : null}

            {editing ? (
              <div className="preview-edit-area">
                <div className="editor-edit-meta">
                  <span className="editor-edit-hint">
                    点击固定文字就地编辑；空位右侧「⋯」可设置名称、提示与输入类型
                  </span>
                </div>
                <InlineEditor
                  blocks={displayedBlocks}
                  values={displayedValues}
                  editableText
                  showBlankMenu
                  onTextChange={(blockId, text) =>
                    setDraftBlocks((blocks) =>
                      blocks.map((block) =>
                        block.type === 'text' && block.id === blockId ? { ...block, text } : block,
                      ),
                    )
                  }
                  onBlankMetaChange={(key, patch) =>
                    setDraftBlocks((blocks) => patchBlankMeta(blocks, key, patch))
                  }
                  onValueChange={(key, value) =>
                    setDraftValues((values) => ({ ...values, [key]: value }))
                  }
                  ariaLabel={`${prompt.title} V${version.versionNo} 快照编辑区`}
                />
              </div>
            ) : version.blocks.length > 0 ? (
              <FillDocumentReadOnly blocks={version.blocks} values={version.values} />
            ) : (
              <div className="editor-text">
                <p className="editor-paragraph">{version.compiledText}</p>
              </div>
            )}
          </article>
        ) : null}
      </div>

      <div className="action-bar preview-action-bar" role="group" aria-label="快照操作">
        {editing ? (
          <>
            <button
              type="button"
              className="btn-line"
              disabled={saving}
              onClick={() => requestLeave('cancel')}
            >
              取消编辑
            </button>
            <button
              type="button"
              className="btn-pill"
              disabled={saving || !dirty}
              aria-busy={saving}
              onClick={() => void saveSnapshot()}
            >
              {saving ? '保存中…' : '保存快照'}
            </button>
          </>
        ) : (
          <>
            {canEdit ? (
              <button type="button" className="btn-line" disabled={!version} onClick={beginEdit}>
                编辑快照
              </button>
            ) : null}
            <button
              type="button"
              className="btn-line"
              disabled={!version}
              onClick={() => void copySnapshotText()}
            >
              {copyLabel}
            </button>
          </>
        )}
        <span className="sr-only" role="status" aria-live="polite">
          {copyState === 'copied' ? '已复制快照文本' : ''}
        </span>
      </div>

      <CopyFallbackDialog
        open={fallback !== null}
        text={fallback?.text ?? ''}
        reason={fallback?.reason ?? 'denied'}
        onOpenChange={(open) => {
          if (!open) setFallback(null);
        }}
      />

      {pendingLeave ? (
        <Dialog open onOpenChange={(open) => !open && setPendingLeave(null)}>
          <DialogContent
            title="放弃未保存的快照修改？"
            description="当前快照的修改尚未保存，离开后会丢失。"
          >
            <DialogFooter>
              <button type="button" className="btn-line" onClick={() => setPendingLeave(null)}>
                继续编辑
              </button>
              <button type="button" className="btn-pill btn-pill--danger" onClick={discardAndLeave}>
                放弃修改
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
