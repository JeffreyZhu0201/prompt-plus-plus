'use client';

import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';

import { EmptyState, ErrorPanel, Skeleton, SkeletonRows } from '@/components/ui/feedback';
import { apiErrorMessage } from '@/lib/api/client';
import { promptQueryOptions, versionsQueryOptions } from '@/lib/query/client';
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/workbench/format';
import { useWorkbenchStore } from '@/stores/workbench-store';

type VersionPaneProps = {
  promptId: string | null;
};

/**
 * 第 4 列：版本存档（PLAN §3.3 / §3.5.3 / §6.3）。
 * - 首行常驻 `latest`（当前模板，不占 versionNo）；
 * - 无快照时在其下显示「复制后会在这里留下第一条快照。」；
 * - 快照行只读展示；版本预览与删除在 M3 接入（M2 不触发 v 状态）。
 * 1024–1279 时由 CSS 变为右侧抽屉，列头按钮「版本 (n)」打开。
 */
export function VersionPane({ promptId }: VersionPaneProps) {
  const setVersionDrawerOpen = useWorkbenchStore((state) => state.setVersionDrawerOpen);
  const promptQuery = useQuery({
    ...promptQueryOptions(promptId ?? ''),
    enabled: Boolean(promptId),
  });
  const versionsQuery = useQuery({
    ...versionsQueryOptions(promptId ?? ''),
    enabled: Boolean(promptId && promptQuery.data),
  });

  const prompt = promptId ? promptQuery.data : undefined;
  const versions = versionsQuery.data?.items ?? [];

  return (
    <section
      className="workbench__column workbench__version"
      aria-label="版本存档"
      id="version-pane"
    >
      <div className="column-header">
        <span className="column-header__title">版本</span>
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
              className="latest-row latest-row--selected"
              aria-current="true"
              title="当前模板（latest）"
              onClick={() => setVersionDrawerOpen(false)}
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
            ) : versions.length === 0 ? (
              <p className="version-empty">复制后会在这里留下第一条快照。</p>
            ) : (
              <ul className="list version-list" aria-label="版本快照">
                {versions.map((version) => (
                  <li key={version.id} className="version-row version-row--static">
                    <div className="version-row__head">
                      <span className="version-row__no">V{version.versionNo}</span>
                      <time
                        className="version-row__time"
                        dateTime={version.createdAt ?? undefined}
                        title={
                          version.createdAt ? formatAbsoluteTime(version.createdAt) : '创建时间未知'
                        }
                        suppressHydrationWarning
                      >
                        {formatRelativeTime(version.createdAt)}
                      </time>
                    </div>
                    <p className="version-row__meta">{version.charCount} 字符 · 只读快照</p>
                  </li>
                ))}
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
    </section>
  );
}
