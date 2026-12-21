'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';

import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { pushToast } from '@/components/ui/toast';
import { apiErrorMessage, apiFetch, apiFieldErrors } from '@/lib/api/client';
import { LIMITS } from '@/lib/limits';
import { invalidateCategories, invalidatePrompts } from '@/lib/query/client';
import {
  countSubtreeTemplates,
  validMoveTargets,
  type MoveTarget,
} from '@/lib/workbench/category-tree';
import type { CategoryNode } from '@/lib/workbench/types';

/* ------------------------------------------------------------------ */
/* 新建 / 重命名分类                                                    */
/* ------------------------------------------------------------------ */

type NameDialogProps = {
  mode: 'create' | 'rename';
  workspaceId: string;
  parent?: CategoryNode | null;
  node?: CategoryNode | null;
  onOpenChange: (open: boolean) => void;
};

type NameForm = { name: string };

export function CategoryNameDialog({
  mode,
  workspaceId,
  parent = null,
  node = null,
  onOpenChange,
}: NameDialogProps) {
  const queryClient = useQueryClient();
  const initialName = mode === 'rename' ? (node?.name ?? '') : '';
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<NameForm>({ defaultValues: { name: initialName } });

  const mutation = useMutation({
    mutationFn: async (name: string) => {
      if (mode === 'rename' && node) {
        return apiFetch<{ category: CategoryNode }>(`/api/v1/categories/${node.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name }),
        });
      }
      return apiFetch<{ category: CategoryNode }>('/api/v1/categories', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          parentId: parent ? parent.id : null,
          name,
        }),
      });
    },
    onSuccess: async (_data, name) => {
      await invalidateCategories(queryClient, workspaceId);
      pushToast(mode === 'rename' ? `已重命名为「${name}」` : `已新建分类「${name}」`, 'success');
      onOpenChange(false);
    },
    onError: (error) => {
      const fields = apiFieldErrors(error);
      const general = apiErrorMessage(error);
      if (fields.name) setError('name', { type: 'server', message: fields.name });
      else setError('root', { type: 'server', message: general });
      pushToast(general, 'error');
    },
  });

  function submit(values: NameForm) {
    const name = values.name.trim();
    if (!name) {
      setError('name', { type: 'server', message: '分类名不能为空' });
      return;
    }
    if (Array.from(name).length > LIMITS.categoryName) {
      setError('name', { type: 'server', message: `分类名不能超过 ${LIMITS.categoryName} 字` });
      return;
    }
    mutation.mutate(name);
  }

  const title = mode === 'rename' ? '重命名分类' : parent ? '新建子分类' : '新建分类';
  const description =
    mode === 'rename'
      ? '改名会同步更新其下子分类的路径。'
      : parent
        ? `父级：${parent.name}（第 ${parent.depth + 2} 层）。同级不能重名。`
        : '分类最多 3 层；同级不能重名。';

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description}>
        <form className="form" onSubmit={handleSubmit(submit)} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="category-name">
              分类名
            </label>
            <input
              id="category-name"
              className="input"
              type="text"
              autoFocus
              maxLength={LIMITS.categoryName}
              placeholder="例如：周报、营销文案"
              aria-invalid={Boolean(errors.name)}
              {...register('name')}
            />
            {errors.name ? (
              <p className="field__error" role="alert">
                {errors.name.message}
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
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              取消
            </button>
            <button type="submit" className="btn-pill" disabled={mutation.isPending}>
              {mutation.isPending ? '保存中…' : mode === 'rename' ? '保存名称' : '新建分类'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* 移动分类                                                            */
/* ------------------------------------------------------------------ */

const ROOT_VALUE = '__root__';

export function CategoryMoveDialog({
  workspaceId,
  tree,
  node,
  onOpenChange,
}: {
  workspaceId: string;
  tree: CategoryNode[];
  node: CategoryNode;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const targets = validMoveTargets(tree, node);
  const initial = targets.find((target) => !target.isCurrentParent) ?? targets[0] ?? null;
  const [targetValue, setTargetValue] = useState<string>(
    initial ? (initial.id ?? ROOT_VALUE) : ROOT_VALUE,
  );
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (parentId: string | null) =>
      apiFetch<{ category: CategoryNode }>(`/api/v1/categories/${node.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ parentId }),
      }),
    onSuccess: async () => {
      await invalidateCategories(queryClient, workspaceId);
      pushToast(`已移动分类「${node.name}」`, 'success');
      onOpenChange(false);
    },
    onError: (error) => {
      const message = apiErrorMessage(error);
      setFormError(message);
      pushToast(message, 'error');
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parentId = targetValue === ROOT_VALUE ? null : targetValue;
    mutation.mutate(parentId);
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        title={`移动分类「${node.name}」`}
        description="选择新的父级分类。分类最多 3 层，不能移动到自己的子分类下。"
      >
        <form className="form" onSubmit={submit}>
          {targets.length === 0 ? (
            <p className="form__error" role="alert">
              没有可移动到的位置；请先调整层级或新建其他分类。
            </p>
          ) : (
            <div className="field">
              <label className="field__label" htmlFor="category-parent">
                新的父级
              </label>
              <select
                id="category-parent"
                className="input select"
                value={targetValue}
                onChange={(event) => setTargetValue(event.target.value)}
              >
                {targets.map((target: MoveTarget) => (
                  <option
                    key={target.id ?? ROOT_VALUE}
                    value={target.id ?? ROOT_VALUE}
                    disabled={target.isCurrentParent}
                  >
                    {target.label}
                    {target.isCurrentParent ? '（当前）' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          {formError ? (
            <p className="form__error" role="alert">
              {formError}
            </p>
          ) : null}
          <DialogFooter>
            <button
              type="button"
              className="btn-line"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              取消
            </button>
            <button
              type="submit"
              className="btn-pill"
              disabled={mutation.isPending || targets.length === 0}
            >
              {mutation.isPending ? '移动中…' : '移动到这里'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* 删除分类                                                            */
/* ------------------------------------------------------------------ */

export function CategoryDeleteDialog({
  workspaceId,
  node,
  onOpenChange,
}: {
  workspaceId: string;
  node: CategoryNode;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const templateCount = countSubtreeTemplates(node);
  const hasChildren = node.children.length > 0;
  const needsStrategy = templateCount > 0 || hasChildren;
  const [strategy, setStrategy] = useState<'reparent' | 'archive'>('reparent');
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      const query = needsStrategy ? `?strategy=${strategy}` : '';
      return apiFetch<{ movedTemplates: number; deletedId: string }>(
        `/api/v1/categories/${node.id}${query}`,
        { method: 'DELETE' },
      );
    },
    onSuccess: async (result) => {
      await Promise.all([
        invalidateCategories(queryClient, workspaceId),
        invalidatePrompts(queryClient, workspaceId),
        queryClient.invalidateQueries({ queryKey: ['prompt'] }),
      ]);
      let message = `已删除分类「${node.name}」`;
      if (needsStrategy && strategy === 'archive') {
        message =
          result.movedTemplates > 0
            ? `已删除分类并归档 ${result.movedTemplates} 个模板`
            : '已删除分类并归档子分类';
      } else if (needsStrategy && result.movedTemplates > 0) {
        message = `已删除分类，${result.movedTemplates} 个模板已移动`;
      }
      pushToast(message, 'success');
      onOpenChange(false);
    },
    onError: (error) => {
      const message = apiErrorMessage(error);
      setFormError(message);
      pushToast(message, 'error');
    },
  });

  const fallbackLabel = node.parentId ? '上级分类' : '默认分类/其他根分类';

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        title={`删除分类「${node.name}」`}
        description={
          needsStrategy
            ? '这个分类下还有内容。请选择处理方式，不会无提示地丢弃模板。'
            : '分类将被软删除；删除后其下没有模板。'
        }
      >
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            setFormError(null);
            mutation.mutate();
          }}
        >
          {needsStrategy ? (
            <fieldset className="strategy-group">
              <legend className="field__label">处理方式</legend>
              <label className="strategy-option">
                <input
                  type="radio"
                  name="strategy"
                  value="reparent"
                  checked={strategy === 'reparent'}
                  onChange={() => setStrategy('reparent')}
                />
                <span className="strategy-option__body">
                  <span className="strategy-option__title">移动模板并保留子分类</span>
                  <span className="strategy-option__hint">
                    {templateCount > 0
                      ? `${templateCount} 个模板移到${fallbackLabel}，子分类随之上移。`
                      : `子分类上移到${fallbackLabel}，模板不删除。`}
                  </span>
                </span>
              </label>
              <label className="strategy-option">
                <input
                  type="radio"
                  name="strategy"
                  value="archive"
                  checked={strategy === 'archive'}
                  onChange={() => setStrategy('archive')}
                />
                <span className="strategy-option__body">
                  <span className="strategy-option__title">一并归档（软删除）</span>
                  <span className="strategy-option__hint">
                    {templateCount > 0
                      ? `${templateCount} 个模板与子分类一并从工作台隐藏，历史版本仍保留。`
                      : '子分类一并从工作台隐藏。'}
                  </span>
                </span>
              </label>
            </fieldset>
          ) : (
            <p className="type-body text-muted">确定删除这个空分类吗？</p>
          )}

          {formError ? (
            <p className="form__error" role="alert">
              {formError}
            </p>
          ) : null}
          <DialogFooter>
            <button
              type="button"
              className="btn-line"
              onClick={() => onOpenChange(false)}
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
