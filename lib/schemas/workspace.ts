import { z } from 'zod';

import { LIMITS } from '@/lib/limits';

import { objectIdSchema } from './common';

export const workspaceCreateSchema = z.object({
  name: z.string().trim().min(1, '工作区名不能为空').max(LIMITS.workspaceName, '工作区名过长'),
});

export const workspacePatchSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, '工作区名不能为空')
      .max(LIMITS.workspaceName, '工作区名过长')
      .optional(),
    settings: z
      .object({
        defaultCategoryId: objectIdSchema.nullable().optional(),
      })
      .optional(),
  })
  .refine((value) => value.name !== undefined || value.settings !== undefined, {
    message: '至少提供一个可修改字段',
  });
