'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';

import { StaticFillDocument } from '@/components/workbench/static-fill-document';
import { ModeSwitch } from '@/components/workbench/mode-switch';
import { EmptyState, ErrorPanel, Skeleton } from '@/components/ui/feedback';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage, isApiClientError } from '@/lib/api/client';
import { promptQueryOptions } from '@/lib/query/client';
import { categoryIndex } from '@/lib/workbench/category-tree';
import { toggleActiveEditor } from '@/lib/workbench/editor-controller';
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/workbench/format';
import type { CategoryNode, PromptDetail } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

export type EditorPaneProps = {
  promptId: string | null;
  userId: string;
  workspaceId: string;
  canEdit: boolean;
  categories: CategoryNode[];
  selectedCategoryId: string | null;
  previewVersionId?: string | null;
  onPreviewExit?: () => void;
  onPromptDuplicated?: (prompt: PromptDetail) => void;
  onMissingPrompt: (promptId: string) => void;
};

type EditorBodyComponent = ComponentType<Omit<EditorPaneProps, 'onMissingPrompt'>>;

/**
 * 第 3 列外壳（服务端初始 HTML / 首屏）：
 * - 列头（标题、面包屑、版本抽屉入口、编辑模式开关）与 M2 填写态首屏由本文件直接渲染，
 *   保持四栏对齐与 RSC 首屏内容；
 * - M3 的编辑会话、自动保存、复制/outbox、空位浮层/清单、版本预览与冲突横幅
 *   全部位于异步 chunk（`editor-body.tsx`，挂载后立即加载），不占首屏 JS 预算；
 * - 编辑模式开关状态由动态会话写入 Zustand（`editorHeader`），无权限/archived/预览/冲突时禁用。
 */
export function EditorPane(props: EditorPaneProps) {
  const { promptId, userId, canEdit, categories, selectedCategoryId, onMissingPrompt } = props;
  const query = useQuery({
    ...promptQueryOptions(promptId ?? ''),
    enabled: Boolean(promptId),
  });
  const openPromptDialog = useWorkbenchStore((state) => state.openPromptDialog);
  const setVersionDrawerOpen = useWorkbenchStore((state) => state.setVersionDrawerOpen);
  const headerState = useWorkbenchStore((state) =>
    promptId ? state.editorHeader[promptId] : undefined,
  );
  const handledMissing = useRef<string | null>(null);
  const [Body, setBody] = useState<EditorBodyComponent | null>(null);

  useEffect(() => {
    let cancelled = false;
    void import('@/components/workbench/editor-body')
      .then((mod) => {
        if (!cancelled) setBody(() => mod.EditorBody);
      })
      .catch(() => {
        // 异步 chunk 加载失败时保留静态填写态（仍可填写空位值）
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const prompt = promptId ? query.data : undefined;

  useEffect(() => {
    if (!promptId || !query.error) return;
    if (!isApiClientError(query.error) || query.error.status !== 404) return;
    if (handledMissing.current === promptId) return;
    handledMissing.current = promptId;
    pushToast('内容不存在或已删除', 'error');
    onMissingPrompt(promptId);
  }, [promptId, query.error, onMissingPrompt]);

  const catIndex = useMemo(() => categoryIndex(categories), [categories]);
  const categoryName = prompt ? (catIndex.get(prompt.categoryId)?.node.name ?? '未分类') : null;

  const switchChecked = headerState?.checked ?? false;
  const switchDisabled = !prompt ? true : (headerState?.disabled ?? true);
  const switchReason = !prompt
    ? '请先选择一个模板'
    : (headerState?.disabledReason ?? '正在载入编辑器…');

  return (
    <section
      id="workbench-editor"
      tabIndex={-1}
      className="workbench__column workbench__editor"
      aria-label="详情与填写"
    >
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
        <ModeSwitch
          checked={switchChecked}
          disabled={switchDisabled}
          disabledReason={switchReason}
          onToggle={() => void toggleActiveEditor()}
        />
      </div>

      {Body ? (
        <Body
          promptId={props.promptId}
          userId={props.userId}
          workspaceId={props.workspaceId}
          canEdit={props.canEdit}
          categories={props.categories}
          selectedCategoryId={props.selectedCategoryId}
          previewVersionId={props.previewVersionId ?? null}
          onPreviewExit={props.onPreviewExit}
          onPromptDuplicated={props.onPromptDuplicated}
        />
      ) : (
        <StaticEditorFallback
          promptId={promptId}
          userId={userId}
          canEdit={canEdit}
          hasCategories={categories.length > 0}
          prompt={prompt}
          categoryName={categoryName}
          isPending={query.isPending}
          isError={query.isError && !query.data}
          errorMessage={query.error ? apiErrorMessage(query.error) : ''}
          onRetry={() => void query.refetch()}
          onCreate={() => openPromptDialog({ type: 'create', categoryId: selectedCategoryId })}
        />
      )}
    </section>
  );
}

type StaticEditorFallbackProps = {
  promptId: string | null;
  userId: string;
  canEdit: boolean;
  hasCategories: boolean;
  prompt: PromptDetail | undefined;
  categoryName: string | null;
  isPending: boolean;
  isError: boolean;
  errorMessage: string;
  onRetry: () => void;
  onCreate: () => void;
};

/** 首屏/异步 chunk 就绪前的填写态（与动态编辑器视图一致，可正常填写空位值）。 */
function StaticEditorFallback({
  promptId,
  userId,
  canEdit,
  hasCategories,
  prompt,
  categoryName,
  isPending,
  isError,
  errorMessage,
  onRetry,
  onCreate,
}: StaticEditorFallbackProps) {
  return (
    <>
      <div className="column-body column-body--editor">
        {!promptId ? (
          <EmptyState
            className="editor-empty"
            message="从左侧选一个提示词，或新建一个模板。"
            hint="选中模板后会在这里显示固定文本与空位。"
          >
            {canEdit && hasCategories ? (
              <button type="button" className="btn-line btn-line--sm" onClick={onCreate}>
                新建模板
              </button>
            ) : null}
          </EmptyState>
        ) : isPending ? (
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
        ) : isError ? (
          <ErrorPanel title="模板加载失败" message={errorMessage} onRetry={onRetry} />
        ) : prompt ? (
          <article className="editor-doc">
            <div className="editor-heading">
              <h1 className="type-title editor-title">{prompt.title}</h1>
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
            <StaticFillDocument prompt={prompt} userId={userId} />
          </article>
        ) : null}
      </div>
      <div className="action-bar" aria-hidden="true" />
    </>
  );
}
