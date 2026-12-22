'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { CategorySelect } from '@/components/ui/category-select';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { TagInput } from '@/components/ui/tag-input';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage, apiFetch, apiFieldErrors } from '@/lib/api/client';
import { LIMITS } from '@/lib/limits';
import {
  invalidateCategories,
  invalidatePrompts,
  patchCachedPrompt,
  promptQueryOptions,
  removeCachedPrompt,
} from '@/lib/query/client';
import { categoryOptions } from '@/lib/workbench/category-tree';
import { textLength } from '@/lib/workbench/format';
import { addTagsFromText } from '@/lib/workbench/tags';
import type { CategoryNode, PromptDetail, PromptSummary } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

type TemplateDialogsProps = {
  workspaceId: string;
  categories: CategoryNode[];
  selectedCategoryId: string | null;
  canEdit: boolean;
  onCreated: (prompt: PromptDetail) => void;
  onUpdated: (prompt: PromptDetail, previousCategoryId: string) => void;
  onDeleted: (prompt: PromptSummary) => void;
};

/**
 * 模板 CRUD 对话框（新建 / 编辑信息 / 删除），由 Zustand 的 promptDialog 驱动。
 * 编辑与删除在缓存上做乐观更新，失败时回滚并失效重取。
 */
export function TemplateDialogs({
  workspaceId,
  categories,
  selectedCategoryId,
  canEdit,
  onCreated,
  onUpdated,
  onDeleted,
}: TemplateDialogsProps) {
  const dialog = useWorkbenchStore((state) => state.promptDialog);
  if (!dialog || !canEdit) return null;

  if (dialog.type === 'create') {
    return (
      <CreateTemplateDialog
        key="create"
        workspaceId={workspaceId}
        categories={categories}
        defaultCategoryId={selectedCategoryId ?? dialog.categoryId}
        onCreated={onCreated}
      />
    );
  }
  if (dialog.type === 'edit') {
    return (
      <EditTemplateDialog
        key={`edit-${dialog.prompt.id}`}
        workspaceId={workspaceId}
        categories={categories}
        prompt={dialog.prompt}
        onUpdated={onUpdated}
      />
    );
  }
  return (
    <DeleteTemplateDialog
      key={`delete-${dialog.prompt.id}`}
      workspaceId={workspaceId}
      prompt={dialog.prompt}
      onDeleted={onDeleted}
    />
  );
}

/* ------------------------------------------------------------------ */
/* 新建模板                                                            */
/* ------------------------------------------------------------------ */

type CreateForm = {
  title: string;
  categoryId: string;
  description: string;
  rawTemplate: string;
};

function CreateTemplateDialog({
  workspaceId,
  categories,
  defaultCategoryId,
  onCreated,
}: {
  workspaceId: string;
  categories: CategoryNode[];
  defaultCategoryId: string | null;
  onCreated: (prompt: PromptDetail) => void;
}) {
  const queryClient = useQueryClient();
  const closePromptDialog = useWorkbenchStore((state) => state.closePromptDialog);
  const options = categoryOptions(categories);
  const initialCategory = options.some((option) => option.id === defaultCategoryId)
    ? (defaultCategoryId as string)
    : (options[0]?.id ?? '');

  const {
    register,
    control,
    handleSubmit,
    setError,
    watch,
    formState: { errors },
  } = useForm<CreateForm>({
    defaultValues: { title: '', categoryId: initialCategory, description: '', rawTemplate: '' },
  });
  const rawTemplate = watch('rawTemplate') ?? '';

  const mutation = useMutation({
    mutationFn: (payload: {
      title: string;
      categoryId: string;
      description: string;
      rawTemplate: string;
    }) =>
      apiFetch<{ prompt: PromptDetail }>('/api/v1/prompts', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, ...payload }),
      }),
    onSuccess: ({ prompt }) => {
      queryClient.setQueryData(promptQueryOptions(prompt.id).queryKey, prompt);
      pushToast(`已创建模板「${prompt.title}」`, 'success');
      closePromptDialog();
      onCreated(prompt);
      void Promise.all([
        invalidatePrompts(queryClient, workspaceId),
        invalidateCategories(queryClient, workspaceId),
      ]);
    },
    onError: (error) => {
      const fields = apiFieldErrors(error);
      const general = apiErrorMessage(error);
      let applied = false;
      for (const field of ['title', 'description', 'categoryId', 'rawTemplate'] as const) {
        if (fields[field]) {
          setError(field, { type: 'server', message: fields[field] });
          applied = true;
        }
      }
      if (!applied) setError('root', { type: 'server', message: general });
      pushToast(general, 'error');
    },
  });

  function submit(values: CreateForm) {
    const title = values.title.trim();
    const description = values.description.trim();
    const raw = values.rawTemplate;
    let invalid = false;

    if (!title) {
      setError('title', { type: 'server', message: '标题不能为空' });
      invalid = true;
    } else if (textLength(title) > LIMITS.title) {
      setError('title', { type: 'server', message: `标题不能超过 ${LIMITS.title} 字` });
      invalid = true;
    }
    if (!values.categoryId || !options.some((option) => option.id === values.categoryId)) {
      setError('categoryId', { type: 'server', message: '请选择分类' });
      invalid = true;
    }
    if (textLength(description) > LIMITS.description) {
      setError('description', {
        type: 'server',
        message: `描述不能超过 ${LIMITS.description} 字`,
      });
      invalid = true;
    }
    if (!raw.trim()) {
      setError('rawTemplate', { type: 'server', message: '模板正文不能为空' });
      invalid = true;
    } else if (textLength(raw) > LIMITS.rawTemplate) {
      setError('rawTemplate', {
        type: 'server',
        message: `模板正文不能超过 ${LIMITS.rawTemplate} 字符`,
      });
      invalid = true;
    }
    if (invalid) return;

    mutation.mutate({ title, categoryId: values.categoryId, description, rawTemplate: raw });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && closePromptDialog()}>
      <DialogContent
        title="新建模板"
        description="固定文本里用 {{key}} 表示空位；保存后可在第 3 列填写。"
        size="lg"
      >
        <form className="form form--compact" onSubmit={handleSubmit(submit)} noValidate>
          <div className="field-row">
            <div className="field field--grow">
              <label className="field__label" htmlFor="create-title">
                标题
              </label>
              <input
                id="create-title"
                className="input"
                type="text"
                autoFocus
                maxLength={LIMITS.title}
                placeholder="例如：周报生成"
                aria-invalid={Boolean(errors.title)}
                {...register('title')}
              />
              {errors.title ? (
                <p className="field__error" role="alert">
                  {errors.title.message}
                </p>
              ) : null}
            </div>
            <div className="field field--category">
              <label className="field__label" htmlFor="create-category">
                分类
              </label>
              <Controller
                control={control}
                name="categoryId"
                render={({ field }) => (
                  <CategorySelect
                    id="create-category"
                    value={field.value}
                    options={options}
                    onChange={field.onChange}
                    ariaInvalid={Boolean(errors.categoryId)}
                    placeholder={options.length === 0 ? '尚无分类' : '请选择分类'}
                  />
                )}
              />
              {errors.categoryId ? (
                <p className="field__error" role="alert">
                  {errors.categoryId.message}
                </p>
              ) : null}
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="create-description">
              描述（可选）
            </label>
            <textarea
              id="create-description"
              className="input textarea"
              rows={2}
              maxLength={LIMITS.description}
              placeholder="一句能在列表里看懂用途的摘要"
              {...register('description')}
            />
            {errors.description ? (
              <p className="field__error" role="alert">
                {errors.description.message}
              </p>
            ) : null}
          </div>

          <div className="field">
            <div className="field__head">
              <label className="field__label" htmlFor="create-raw">
                模板正文
              </label>
              <span className="field__count">
                {textLength(rawTemplate)} / {LIMITS.rawTemplate}
              </span>
            </div>
            <textarea
              id="create-raw"
              className="input textarea mono-input"
              rows={8}
              spellCheck={false}
              placeholder={
                '例如：你是一位资深编辑。请为 {{product}} 写一段面向 {{audience}} 的介绍。'
              }
              aria-invalid={Boolean(errors.rawTemplate)}
              {...register('rawTemplate')}
            />
            <p className="field__hint">
              用 {'{{key}}'} 插入空位，例如 {'{{product}}'}；普通文本原样保留。
            </p>
            {errors.rawTemplate ? (
              <p className="field__error" role="alert">
                {errors.rawTemplate.message}
              </p>
            ) : null}
          </div>

          {errors.root?.message ? (
            <p className="form__error" role="alert">
              {errors.root.message}
            </p>
          ) : null}

          <DialogFooter>
            <button
              type="button"
              className="btn-line"
              onClick={closePromptDialog}
              disabled={mutation.isPending}
            >
              取消
            </button>
            <button
              type="submit"
              className="btn-pill"
              disabled={mutation.isPending || options.length === 0}
            >
              {mutation.isPending ? '创建中…' : '新建模板'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* 编辑模板信息                                                        */
/* ------------------------------------------------------------------ */

type EditForm = {
  title: string;
  categoryId: string;
  description: string;
};

type EditPayload = {
  title: string;
  categoryId: string;
  description: string;
  tags: string[];
};

function sameStringArray(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function EditTemplateDialog({
  workspaceId,
  categories,
  prompt,
  onUpdated,
}: {
  workspaceId: string;
  categories: CategoryNode[];
  prompt: PromptSummary;
  onUpdated: (prompt: PromptDetail, previousCategoryId: string) => void;
}) {
  const queryClient = useQueryClient();
  const closePromptDialog = useWorkbenchStore((state) => state.closePromptDialog);
  const options = categoryOptions(categories);
  const [formError, setFormError] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>(prompt.tags);
  const [tagText, setTagText] = useState('');
  const [tagError, setTagError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<EditForm>({
    defaultValues: {
      title: prompt.title,
      categoryId: prompt.categoryId,
      description: prompt.description,
    },
  });

  const mutation = useMutation({
    mutationFn: (payload: EditPayload) =>
      apiFetch<{ prompt: PromptDetail }>(`/api/v1/prompts/${prompt.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ rev: prompt.rev, ...payload }),
      }),
    onMutate: async (payload) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: promptQueryOptions(prompt.id).queryKey }),
        queryClient.cancelQueries({ queryKey: ['prompts', workspaceId] }),
      ]);
      const rollback = patchCachedPrompt(queryClient, workspaceId, prompt.id, {
        title: payload.title,
        description: payload.description,
        categoryId: payload.categoryId,
        tags: payload.tags,
      });
      return { rollback };
    },
    onSuccess: (data) => {
      queryClient.setQueryData(promptQueryOptions(data.prompt.id).queryKey, data.prompt);
      pushToast('已保存模板信息', 'success');
      closePromptDialog();
      onUpdated(data.prompt, prompt.categoryId);
    },
    onError: (error, _payload, context) => {
      context?.rollback();
      setFormError(null);
      const fields = apiFieldErrors(error);
      const general = apiErrorMessage(error);
      let applied = false;
      for (const field of ['title', 'description', 'categoryId', 'tags'] as const) {
        if (fields[field]) {
          if (field === 'tags') setTagError(fields[field]);
          else setError(field, { type: 'server', message: fields[field] });
          applied = true;
        }
      }
      if (!applied) setFormError(general);
      pushToast(general, 'error');
    },
    onSettled: async () => {
      await Promise.all([
        invalidatePrompts(queryClient, workspaceId),
        invalidateCategories(queryClient, workspaceId),
        queryClient.invalidateQueries({ queryKey: promptQueryOptions(prompt.id).queryKey }),
      ]);
    },
  });

  function submit(values: EditForm) {
    setFormError(null);
    setTagError(null);
    const title = values.title.trim();
    const description = values.description.trim();
    const tagResult = addTagsFromText(tags, tagText);
    const nextTags = tagResult.tags;
    let invalid = false;

    if (!title) {
      setError('title', { type: 'server', message: '标题不能为空' });
      invalid = true;
    } else if (textLength(title) > LIMITS.title) {
      setError('title', { type: 'server', message: `标题不能超过 ${LIMITS.title} 字` });
      invalid = true;
    }
    if (!values.categoryId || !options.some((option) => option.id === values.categoryId)) {
      setError('categoryId', { type: 'server', message: '请选择分类' });
      invalid = true;
    }
    if (textLength(description) > LIMITS.description) {
      setError('description', {
        type: 'server',
        message: `描述不能超过 ${LIMITS.description} 字`,
      });
      invalid = true;
    }
    if (tagResult.error) {
      setTagError(tagResult.error);
      invalid = true;
    }
    if (invalid) return;

    const unchanged =
      title === prompt.title &&
      description === prompt.description &&
      values.categoryId === prompt.categoryId &&
      sameStringArray(nextTags, prompt.tags);
    if (unchanged) {
      closePromptDialog();
      return;
    }
    mutation.mutate({ title, categoryId: values.categoryId, description, tags: nextTags });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && closePromptDialog()}>
      <DialogContent title="编辑模板信息" description="修改标题、描述、分类与标签。">
        <form className="form form--compact" onSubmit={handleSubmit(submit)} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="edit-title">
              标题
            </label>
            <input
              id="edit-title"
              className="input"
              type="text"
              autoFocus
              maxLength={LIMITS.title}
              aria-invalid={Boolean(errors.title)}
              {...register('title')}
            />
            {errors.title ? (
              <p className="field__error" role="alert">
                {errors.title.message}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label className="field__label" htmlFor="edit-category">
              分类
            </label>
            <Controller
              control={control}
              name="categoryId"
              render={({ field }) => (
                <CategorySelect
                  id="edit-category"
                  value={field.value}
                  options={options}
                  onChange={field.onChange}
                  ariaInvalid={Boolean(errors.categoryId)}
                  placeholder="请选择分类"
                />
              )}
            />
            {errors.categoryId ? (
              <p className="field__error" role="alert">
                {errors.categoryId.message}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label className="field__label" htmlFor="edit-description">
              描述
            </label>
            <textarea
              id="edit-description"
              className="input textarea"
              rows={2}
              maxLength={LIMITS.description}
              {...register('description')}
            />
            {errors.description ? (
              <p className="field__error" role="alert">
                {errors.description.message}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label className="field__label" htmlFor="edit-tags">
              标签
            </label>
            <TagInput
              id="edit-tags"
              tags={tags}
              text={tagText}
              onTagsChange={setTags}
              onTextChange={setTagText}
              ariaInvalid={Boolean(tagError)}
              ariaDescribedBy="edit-tags-hint"
              onError={setTagError}
            />
            <p className="field__hint" id="edit-tags-hint">
              输入后按 Tab 生成标签；最多 {LIMITS.tags} 个，每个不超过 {LIMITS.tagLength}{' '}
              字；重复标签会自动合并。
            </p>
            {tagError ? (
              <p className="field__error" role="alert">
                {tagError}
              </p>
            ) : null}
          </div>

          {formError || errors.root?.message ? (
            <p className="form__error" role="alert">
              {formError ?? errors.root?.message}
            </p>
          ) : null}

          <DialogFooter>
            <button
              type="button"
              className="btn-line"
              onClick={closePromptDialog}
              disabled={mutation.isPending}
            >
              取消
            </button>
            <button type="submit" className="btn-pill" disabled={mutation.isPending}>
              {mutation.isPending ? '保存中…' : '保存修改'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* 删除模板                                                            */
/* ------------------------------------------------------------------ */

function DeleteTemplateDialog({
  workspaceId,
  prompt,
  onDeleted,
}: {
  workspaceId: string;
  prompt: PromptSummary;
  onDeleted: (prompt: PromptSummary) => void;
}) {
  const queryClient = useQueryClient();
  const closePromptDialog = useWorkbenchStore((state) => state.closePromptDialog);
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => apiFetch<void>(`/api/v1/prompts/${prompt.id}`, { method: 'DELETE' }),
    onMutate: async () => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: promptQueryOptions(prompt.id).queryKey }),
        queryClient.cancelQueries({ queryKey: ['prompts', workspaceId] }),
      ]);
      // 只从列表缓存移除；详情缓存保留到删除成功/失败，避免观察者触发多余 404 请求
      const rollback = removeCachedPrompt(queryClient, workspaceId, prompt.id, {
        includeDetail: false,
      });
      return { rollback };
    },
    onSuccess: () => {
      pushToast(`已删除模板「${prompt.title}」`, 'success');
      closePromptDialog();
      onDeleted(prompt);
      void Promise.all([
        invalidatePrompts(queryClient, workspaceId),
        invalidateCategories(queryClient, workspaceId),
      ]);
    },
    onError: (error, _variables, context) => {
      context?.rollback();
      const message = apiErrorMessage(error);
      setFormError(message);
      pushToast(message, 'error');
    },
    onSettled: async () => {
      await Promise.all([
        invalidatePrompts(queryClient, workspaceId),
        invalidateCategories(queryClient, workspaceId),
      ]);
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && closePromptDialog()}>
      <DialogContent
        title={`删除模板「${prompt.title}」`}
        description="模板将被软删除，不再出现在列表与搜索结果中；历史版本快照仍保留。"
      >
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            setFormError(null);
            mutation.mutate();
          }}
        >
          <p className="type-body text-muted">删除后无法在工作台恢复该模板。</p>
          {formError ? (
            <p className="form__error" role="alert">
              {formError}
            </p>
          ) : null}
          <DialogFooter>
            <button
              type="button"
              className="btn-line"
              onClick={closePromptDialog}
              disabled={mutation.isPending}
            >
              取消
            </button>
            <button
              type="submit"
              className="btn-pill btn-pill--danger"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? '删除中…' : '确认删除'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
