'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { CopyFallbackDialog } from '@/components/workbench/copy-fallback-dialog';
import { FillDocumentReadOnly } from '@/components/workbench/fill-document';
import { ErrorPanel, Skeleton } from '@/components/ui/feedback';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage, isApiClientError } from '@/lib/api/client';
import { versionDetailQueryOptions } from '@/lib/query/client';
import { writeClipboardText, type ClipboardFailureReason } from '@/lib/workbench/clipboard';
import { formatAbsoluteTime } from '@/lib/workbench/format';
import type { PromptDetail } from '@/lib/workbench/types';

type VersionPreviewProps = {
  prompt: PromptDetail;
  versionId: string;
  onExit: () => void;
};

/**
 * 版本预览（PLAN §3.4.5）：第 3 列整列临时替换为只读快照。
 *
 * - 顶部 32px 横幅「正在查看 V{n} 快照 · 时间」+「返回 latest」；
 * - 正文复用填写态版式（FillDocument readOnly），空位显示快照 values；
 * - 不显示「存档并复制 / 仅复制」，只提供「复制此快照文本」——仅写剪贴板；
 * - 不写模板、不新增版本、不写 CopyEvent（唯一请求是读取快照的 GET）。
 */
export function VersionPreview({ prompt, versionId, onExit }: VersionPreviewProps) {
  const query = useQuery(versionDetailQueryOptions(prompt.id, versionId));
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [fallback, setFallback] = useState<{
    text: string;
    reason: ClipboardFailureReason;
  } | null>(null);
  const handledMissingRef = useRef<string | null>(null);
  const resetTimerRef = useRef<number | null>(null);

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
  }, [versionId]);

  useEffect(
    () => () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    },
    [],
  );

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

  const version = query.data;
  const copyLabel =
    copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败' : '复制此快照文本';

  return (
    <>
      <div className="preview-banner">
        <span className="preview-banner__chip">{version ? `V${version.versionNo}` : '快照'}</span>
        <span className="preview-banner__text" role="status" aria-live="polite">
          {version
            ? `正在查看 V${version.versionNo} 快照 · ${formatAbsoluteTime(version.createdAt)}`
            : '正在查看快照'}
        </span>
        <button type="button" className="preview-banner__back" onClick={onExit}>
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
          <article className="editor-doc preview-doc" aria-label={`V${version.versionNo} 只读快照`}>
            <div className="preview-heading">
              <div className="preview-heading__row">
                <h1 className="type-title editor-title">{prompt.title}</h1>
                <span className="tag-chip preview-version-chip">V{version.versionNo}</span>
              </div>
              <p className="type-caption editor-subtitle">
                只读快照 · {version.charCount} 字符 ·{' '}
                <time dateTime={version.createdAt ?? undefined}>
                  {formatAbsoluteTime(version.createdAt)}
                </time>
              </p>
            </div>
            {version.blocks.length > 0 ? (
              <FillDocumentReadOnly blocks={version.blocks} values={version.values} />
            ) : (
              <div className="editor-text">
                <p className="editor-paragraph">{version.compiledText}</p>
              </div>
            )}
          </article>
        ) : null}
      </div>

      <div className="action-bar preview-action-bar" role="group" aria-label="快照复制">
        <button
          type="button"
          className="btn-line"
          disabled={!version}
          onClick={() => void copySnapshotText()}
        >
          {copyLabel}
        </button>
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
    </>
  );
}
