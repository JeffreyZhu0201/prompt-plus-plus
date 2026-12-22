'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

import { EmptyState, ErrorPanel, Skeleton, SkeletonRows } from '@/components/ui/feedback';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage } from '@/lib/api/client';
import { promptQueryOptions, versionsQueryOptions } from '@/lib/query/client';
import { queryKeys } from '@/lib/query/keys';
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/workbench/format';
import type { VersionSummary } from '@/lib/workbench/types';
import { cn } from '@/lib/utils/cn';
import { useWorkbenchStore } from '@/stores/workbench-store';

const VersionDeleteDialog = dynamic(
  () =>
    import('@/components/workbench/version-delete-dialog').then((mod) => mod.VersionDeleteDialog),
  { ssr: false },
);

const VersionHoverLayer = dynamic(
  () => import('@/components/workbench/version-hover-preview').then((mod) => mod.VersionHoverLayer),
  { ssr: false, loading: () => null },
);

type VersionPaneProps = {
  promptId: string | null;
  canEdit?: boolean;
  previewVersionId?: string | null;
  onPreview?: (versionId: string) => void;
  onExitPreview?: () => void;
};

/**
 * 第 4 列：版本存档（PLAN §3.3 / §3.5.3 / §6.3）。
 * - 首行常驻 `latest`（当前模板，不占 versionNo），点击退出预览；
 * - 无快照时在其下显示「复制后会在这里留下第一条快照。」；
 * - 快照行显示版本号、相对时间、字数与使用次数；点击进入第 3 列只读预览；
 * - owner/editor 可删除快照（软删除，二次确认）；
 * - 1024–1279 时由 CSS 变为右侧抽屉，列头按钮「版本 (n)」打开。
 */
export function VersionPane({
  promptId,
  canEdit = false,
  previewVersionId = null,
  onPreview,
  onExitPreview,
}: VersionPaneProps) {
  const queryClient = useQueryClient();
  const setVersionDrawerOpen = useWorkbenchStore((state) => state.setVersionDrawerOpen);
  const highlightVersion = useWorkbenchStore((state) => state.highlightVersion);
  const clearHighlightVersion = useWorkbenchStore((state) => state.clearHighlightVersion);
  const promptQuery = useQuery({
    ...promptQueryOptions(promptId ?? ''),
    enabled: Boolean(promptId),
  });
  const versionsQuery = useQuery({
    ...versionsQueryOptions(promptId ?? ''),
    enabled: Boolean(promptId && promptQuery.data),
  });

  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<VersionSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!highlightVersion || highlightVersion.promptId !== promptId) return;
    setHighlightId(highlightVersion.versionId);
    const timer = window.setTimeout(() => {
      setHighlightId(null);
      clearHighlightVersion();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [highlightVersion, promptId, clearHighlightVersion]);

  const prompt = promptId ? promptQuery.data : undefined;
  const versions = versionsQuery.data?.items ?? [];
  const previewing = Boolean(previewVersionId);

  async function confirmDelete() {
    if (!promptId || !pendingDelete || deleting) return;
    const target = pendingDelete;
    setDeleting(true);
    try {
      const { deleteVersionRemote } = await import('@/lib/workbench/copy-client');
      await deleteVersionRemote(promptId, target.id);
      queryClient.setQueryData<{ items: VersionSummary[]; nextCursor: string | null }>(
        versionsQueryOptions(promptId).queryKey,
        (old) => (old ? { ...old, items: old.items.filter((item) => item.id !== target.id) } : old),
      );
      pushToast(`已删除 V${target.versionNo} 快照`, 'success');
      setPendingDelete(null);
      if (previewVersionId === target.id) onExitPreview?.();
      queryClient.removeQueries({ queryKey: queryKeys.version(promptId, target.id), exact: true });
      // 列表中的 useCount 等汇总信息以服务端为准
      void queryClient.invalidateQueries({ queryKey: queryKeys.versions(promptId), exact: true });
      void queryClient.invalidateQueries({ queryKey: queryKeys.prompt(promptId), exact: true });
    } catch (error) {
      pushToast(apiErrorMessage(error), 'error');
    } finally {
      setDeleting(false);
    }
  }

  function handlePreview(version: VersionSummary) {
    if (previewVersionId === version.id) return;
    setVersionDrawerOpen(false);
    onPreview?.(version.id);
  }

  return (
    <section
      className="workbench__column workbench__version"
      aria-label="版本存档"
      id="version-pane"
    >
      <div className="column-header">
        <span className="version-title-wrap">
          <span
            className="column-header__title version-title"
            tabIndex={0}
            aria-describedby="version-header-hint"
          >
            版本
          </span>
          <span role="tooltip" id="version-header-hint" className="version-header-tooltip">
            复制后会在这里留下第一条快照。
          </span>
        </span>
        <span className="column-header__spacer" />
        {prompt ? <span className="column-header__meta">{prompt.copyCount} 次复制</span> : null}
        <button
          type="button"
          className="icon-btn drawer-close"
          aria-label="关闭版本抽屉"
          title="关闭版本"
          onClick={() => setVersionDrawerOpen(false)}
        >
          <X size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      <div className="column-body column-body--list">
        {!promptId ? (
          <EmptyState message="选中模板后，这里会显示版本快照。" />
        ) : promptQuery.isPending ? (
          <div className="version-skeleton" role="status" aria-label="正在加载版本">
            <Skeleton className="latest-skeleton" />
            <SkeletonRows count={4} rowClassName="skeleton-rows--version" />
          </div>
        ) : promptQuery.isError && !promptQuery.data ? (
          <ErrorPanel
            title="版本加载失败"
            message={apiErrorMessage(promptQuery.error)}
            onRetry={() => void promptQuery.refetch()}
          />
        ) : prompt ? (
          <>
            <button
              type="button"
              className={cn('latest-row', !previewing && 'latest-row--selected')}
              aria-current={!previewing ? 'true' : undefined}
              title="当前模板（latest）"
              onClick={() => {
                onExitPreview?.();
                setVersionDrawerOpen(false);
              }}
            >
              <span className="latest-row__badge">latest</span>
              <span className="latest-row__label">当前模板</span>
              <time
                className="latest-row__time"
                dateTime={prompt.updatedAt ?? undefined}
                title={
                  prompt.updatedAt
                    ? `更新于 ${formatAbsoluteTime(prompt.updatedAt)}`
                    : '更新时间未知'
                }
                suppressHydrationWarning
              >
                {formatRelativeTime(prompt.updatedAt)}
              </time>
            </button>

            {versionsQuery.isPending ? (
              <SkeletonRows count={4} rowClassName="skeleton-rows--version" label="正在加载快照" />
            ) : versionsQuery.isError && !versionsQuery.data ? (
              <ErrorPanel
                title="版本列表加载失败"
                message={apiErrorMessage(versionsQuery.error)}
                onRetry={() => void versionsQuery.refetch()}
              />
            ) : versions.length === 0 ? null : (
              <ul className="list version-list" aria-label="版本快照">
                {versions.map((version) => {
                  const selected = previewVersionId === version.id;
                  const highlighted = highlightId === version.id;
                  return (
                    <li key={version.id} className="version-row-item">
                      <button
                        type="button"
                        className={cn(
                          'version-row',
                          'version-row--clickable',
                          selected && 'version-row--selected',
                          highlighted && 'version-row--new',
                        )}
                        aria-label={`查看 V${version.versionNo} 快照`}
                        aria-current={selected ? 'true' : undefined}
                        data-version-id={version.id}
                        onClick={() => handlePreview(version)}
                      >
                        <span className="version-row__head">
                          <span className="version-row__no">V{version.versionNo}</span>
                          <time
                            className="version-row__time"
                            dateTime={version.createdAt ?? undefined}
                            title={
                              version.createdAt
                                ? formatAbsoluteTime(version.createdAt)
                                : '创建时间未知'
                            }
                            suppressHydrationWarning
                          >
                            {formatRelativeTime(version.createdAt)}
                          </time>
                          {canEdit ? (
                            <span className="version-row__delete-space" aria-hidden="true" />
                          ) : null}
                        </span>
                        <span className="version-row__meta">
                          {version.charCount} 字符 · 只读快照
                          {(version.useCount ?? 0) > 0 ? (
                            <span className="version-row__uses"> · 使用 {version.useCount} 次</span>
                          ) : null}
                        </span>
                      </button>
                      {canEdit ? (
                        <button
                          type="button"
                          className="version-row__delete"
                          aria-label={`删除 V${version.versionNo} 快照`}
                          title={`删除 V${version.versionNo} 快照`}
                          onClick={() => setPendingDelete(version)}
                        >
                          <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}

            {versionsQuery.isError && versionsQuery.data ? (
              <p className="inline-error" role="alert">
                版本列表刷新失败
              </p>
            ) : null}
          </>
        ) : null}
      </div>

      {promptId ? <VersionHoverLayer promptId={promptId} versions={versions} /> : null}

      {pendingDelete ? (
        <VersionDeleteDialog
          version={pendingDelete}
          deleting={deleting}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void confirmDelete()}
        />
      ) : null}
    </section>
  );
}
