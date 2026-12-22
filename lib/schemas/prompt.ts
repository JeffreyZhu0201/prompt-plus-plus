import { z } from 'zod';

import { BLANK_INPUTS, PROMPT_STATUSES } from '@/lib/db/models/constants';
import { LIMITS } from '@/lib/limits';

import { objectIdSchema } from './common';

const blockIdSchema = z.string().max(24).optional();

const textBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal('text'),
  text: z.string(),
});

const blankBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal('blank'),
  key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{1,23}$/, 'key 需为 2–24 字符，字母开头'),
  label: z
    .string()
    .trim()
    .min(1, '空位名称不能为空')
    .max(LIMITS.blankLabel, '空位名称过长')
    .optional(),
  hint: z.string().max(LIMITS.blankHint, '提示过长').optional(),
  input: z.enum(BLANK_INPUTS).optional(),
  options: z
    .array(z.string().trim().min(1).max(40))
    .max(LIMITS.blankOptions, '选项过多')
    .optional(),
  required: z.boolean().optional(),
  maxLength: z.number().int().min(1).max(100_000).optional(),
  defaultValue: z.string().max(100_000).optional(),
});

export const blockSchema = z.discriminatedUnion('type', [textBlockSchema, blankBlockSchema]);

const tagsSchema = z
  .array(z.string().trim().min(1).max(LIMITS.tagLength, '标签过长'))
  .max(LIMITS.tags, '标签过多')
  .transform((tags) => Array.from(new Set(tags)));

const rawTemplateSchema = z.string().max(LIMITS.rawTemplate, '模板正文超长');

export const promptCreateSchema = z
  .object({
    workspaceId: objectIdSchema,
    categoryId: objectIdSchema,
    title: z.string().trim().min(1, '标题不能为空').max(LIMITS.title, '标题过长'),
    description: z.string().max(LIMITS.description, '描述过长').optional(),
    rawTemplate: rawTemplateSchema,
    blocks: z.array(blockSchema).max(LIMITS.blocks, 'Block 数量超限').optional(),
    tags: tagsSchema.optional(),
    status: z.enum(PROMPT_STATUSES).optional(),
  })
  .refine((value) => value.rawTemplate.length > 0 || (value.blocks?.length ?? 0) > 0, {
    message: '模板正文不能为空',
    path: ['rawTemplate'],
  });

export type PromptCreateInput = z.infer<typeof promptCreateSchema>;

export const promptUpdateSchema = z.object({
  rev: z.number().int().min(1, 'rev 无效'),
  title: z.string().trim().min(1, '标题不能为空').max(LIMITS.title, '标题过长').optional(),
  description: z.string().max(LIMITS.description, '描述过长').optional(),
  rawTemplate: rawTemplateSchema.optional(),
  blocks: z.array(blockSchema).max(LIMITS.blocks, 'Block 数量超限').optional(),
  categoryId: objectIdSchema.optional(),
  tags: tagsSchema.optional(),
  status: z.enum(PROMPT_STATUSES).optional(),
});

export type PromptUpdateInput = z.infer<typeof promptUpdateSchema>;

export const promptListQuerySchema = z.object({
  workspaceId: objectIdSchema,
  categoryId: objectIdSchema.optional(),
  q: z.string().trim().max(200).optional(),
  includeChildren: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  sort: z.enum(['updatedAt', 'createdAt', 'title', 'copyCount', 'manual']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  cursor: z.string().max(500).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'limit 至少为 1')
    .max(LIMITS.maxPageSize, 'limit 最大 100')
    .optional(),
});

export const compileSchema = z.object({
  values: z.record(z.string(), z.string()).optional(),
});

export type CompileInput = z.infer<typeof compileSchema>;

/** M2 第 4 列只读版本列表分页（不含 compiledText）。 */
export const versionListQuerySchema = z.object({
  cursor: z.string().max(500).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'limit 至少为 1')
    .max(LIMITS.maxPageSize, 'limit 最大 100')
    .optional(),
});

/**
 * POST /api/v1/prompts/:id/copies（PLAN §5.3）：
 * values 只允许模板中存在的 key（服务端忽略未知 key 并重算编译）；
 * clientContentHash 仅用于诊断；clientRequestId 为 outbox 重试幂等键。
 */
export const copyCreateSchema = z.object({
  rev: z.number().int().min(1, 'rev 无效'),
  values: z.record(z.string().min(1).max(64), z.string().max(100_000)).optional(),
  clientContentHash: z.string().max(128).optional(),
  source: z.string().max(32).optional(),
  clientRequestId: z.string().min(1).max(64).optional(),
});

export type CopyCreateInput = z.infer<typeof copyCreateSchema>;

/** POST /api/v1/prompts/:id/duplicate：标题与可选正文覆盖，用于 409 冲突「另存副本」。 */
export const promptDuplicateSchema = z.object({
  title: z.string().trim().min(1, '标题不能为空').max(LIMITS.title, '标题过长').optional(),
  description: z.string().max(LIMITS.description, '描述过长').optional(),
  rawTemplate: rawTemplateSchema.optional(),
  blocks: z.array(blockSchema).max(LIMITS.blocks, 'Block 数量超限').optional(),
  tags: tagsSchema.optional(),
});

export type PromptDuplicateInput = z.infer<typeof promptDuplicateSchema>;

/** POST /api/v1/prompts/reorder：同分类内手动排序（editor+，需 sort=manual 下使用）。 */
export const promptReorderSchema = z.object({
  workspaceId: objectIdSchema,
  categoryId: objectIdSchema,
  orderedIds: z.array(objectIdSchema).min(1, '排序列表不能为空').max(500, '排序列表过长'),
});

export type PromptReorderInput = z.infer<typeof promptReorderSchema>;

/**
 * PATCH /api/v1/prompts/:id/versions/:versionId（editor+）：
 * 只编辑该快照的 blocks（及可选 values），服务端重算 compiledText/contentHash；
 * rev 为快照乐观锁版本号（回调后 +1）。
 */
export const versionPatchSchema = z.object({
  rev: z.number().int().min(1, 'rev 无效'),
  blocks: z.array(blockSchema).max(LIMITS.blocks, 'Block 数量超限'),
  values: z.record(z.string().min(1).max(64), z.string().max(100_000)).optional(),
});

export type VersionPatchInput = z.infer<typeof versionPatchSchema>;
