'use client';

import { useQuery } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { ActionBar } from '@/components/workbench/action-bar';
import { FillDocument } from '@/components/workbench/fill-document';
import { ModeSwitch } from '@/components/workbench/mode-switch';
import { EmptyState, ErrorPanel } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/feedback';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage, isApiClientError } from '@/lib/api/client';
import { promptQueryOptions } from '@/lib/query/client';
import { categoryIndex } from '@/lib/workbench/category-tree';
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/workbench/format';
import type { CategoryNode } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

type EditorPaneProps = {
  promptId: string | null;
  userId: string;
  canEdit: boolean;
  categories: CategoryNode[];
  selectedCategoryId: string | null;
  onMissingPrompt: (promptId: string) => void;
};

/**
 * 第 3 列：详情 / 填写态（PLAN §3.3 / §6.3）。
 * M2 只读展示模板正文并提供空位简单输入；保存并复制、编辑模式与自动保存属于 M3。
 */
export function EditorPane({
  promptId,
  userId,
  canEdit,
  categories,
  selectedCategoryId,
  onMissingPrompt,
}: EditorPaneProps) {
  const query = useQuery({
    ...promptQueryOptions(promptId ?? ''),
    enabled: Boolean(promptId),
  });
  const openPromptDialog = useWorkbenchStore((state) => state.openPromptDialog);
  const setVersionDrawerOpen = useWorkbenchStore((state) => state.setVersionDrawerOpen);
  const handledMissing = useRef<string | null>(null);

  const prompt = promptId ? query.data : undefined;

  useEffect(() => {
    if (!promptId || !query.error) return;
    if (!isApiClientError(query.error) || query.error.status !== 404) return;
    if (handledMissing.current === promptId) return;
    handledMissing.current = promptId;
    pushToast('内容不存在或已删除', 'error');
    onMissingPrompt(promptId);
  }, [promptId, query.error, onMissingPrompt]);

  const catIndex = categoryIndex(categories);
  const categoryName = prompt ? (catIndex.get(prompt.categoryId)?.node.name ?? '未分类') : null;

  return (
    <section className="workbench__column workbench__editor" aria-label="详情与填写">
      <div className="column-header editor-column-header">
        <span className="column-header__title">详情</span>
        {prompt ? (
          <span className="editor-column-header__crumb">
            / {categoryName} / {prompt.title}
          </span>
        ) : null}
        <span className="column-header__spacer" />
        {prompt ? (
          <button
            type="button"
            className="ghost-btn versions-trigger"
            onClick={() => setVersionDrawerOpen(true)}
            aria-label={`打开版本抽屉，共 ${prompt.lastVersionNo} 个版本`}
          >
            版本 ({prompt.lastVersionNo})
          </button>
        ) : null}
        <ModeSwitch />
      </div>

      <div className="column-body column-body--editor">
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
                onClick={() => openPromptDialog({ type: 'create', categoryId: selectedCategoryId })}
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
                    title={prompt.updatedAt ? formatAbsoluteTime(prompt.updatedAt) : '更新时间未知'}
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

            <FillDocument prompt={prompt} userId={userId} />

            {query.isError ? (
              <p className="inline-error editor-refresh-error" role="alert">
                模板刷新失败：{apiErrorMessage(query.error)}
              </p>
            ) : null}
          </article>
        ) : null}
      </div>

      <ActionBar />
    </section>
  );
}
