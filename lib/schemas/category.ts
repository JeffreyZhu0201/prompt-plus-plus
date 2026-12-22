import { z } from 'zod';

import { LIMITS } from '@/lib/limits';

import { objectIdSchema } from './common';

export const categoryCreateSchema = z.object({
  workspaceId: objectIdSchema,
  parentId: objectIdSchema.nullable().optional(),
  name: z.string().trim().min(1, '分类名不能为空').max(LIMITS.categoryName, '分类名过长'),
  sortOrder: z.number().int().min(0).max(1_000_000).optional(),
});

export const categoryPatchSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, '分类名不能为空')
      .max(LIMITS.categoryName, '分类名过长')
      .optional(),
    parentId: objectIdSchema.nullable().optional(),
    sortOrder: z.number().int().min(0).max(1_000_000).optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined || value.parentId !== undefined || value.sortOrder !== undefined,
    { message: '至少提供一个可修改字段' },
  );

export const categoryListQuerySchema = z.object({
  workspaceId: objectIdSchema,
});

export const categoryDeleteQuerySchema = z.object({
  strategy: z.enum(['reparent', 'archive']).optional(),
});

/** POST /api/v1/categories/reorder：同父级分类批量重排（editor+）。 */
export const categoryReorderSchema = z.object({
  workspaceId: objectIdSchema,
  parentId: objectIdSchema.nullable().optional(),
  orderedIds: z.array(objectIdSchema).min(1, '排序列表不能为空').max(500, '排序列表过长'),
});

export type CategoryReorderInput = z.infer<typeof categoryReorderSchema>;
