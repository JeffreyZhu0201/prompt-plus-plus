import { nanoid } from 'nanoid';

import { ApiError } from '@/lib/api/error';
import {
  toPromptDto,
  toPromptSummaryDto,
  type PromptDto,
  type PromptSummaryDto,
} from '@/lib/api/dto';
import { decodeCursor, encodeCursor } from '@/lib/api/pagination';
import { connectDB } from '@/lib/db/mongoose';
import { Category, PromptTemplate } from '@/lib/db/models';
import type { IPromptTemplate } from '@/lib/db/models';
import { LIMITS } from '@/lib/limits';
import { blankContent, extractMeta, normalize, parse, render, toBlocks } from '@/lib/prompt/blocks';
import { blockStats } from '@/lib/prompt/blocks';
import { compile } from '@/lib/prompt/compile';
import type { Block, BlockContent } from '@/lib/prompt/types';
import type { PromptCreateInput, PromptUpdateInput } from '@/lib/schemas/prompt';

import { collectCategoryIds, findCategoryForMember } from './categories';
import type { TenantContext } from '@/lib/auth/guards';
import { requireMembership } from '@/lib/auth/guards';

export type PromptDoc = IPromptTemplate & { _id: { toString(): string } };

const newBlockId = () => nanoid(12);

type InputBlock = NonNullable<PromptCreateInput['blocks']>[number];

function storageFromInputBlocks(blocks: InputBlock[]): Block[] {
  return blocks
    .filter((block) => block.type === 'blank' || block.text.length > 0)
    .map((block) =>
      block.type === 'text'
        ? { id: block.id ?? newBlockId(), type: 'text', text: block.text }
        : { id: block.id ?? newBlockId(), ...blankContent(block.key, block) },
    );
}

function assertBlankLimit(content: BlockContent[]): void {
  const stats = blockStats(content);
  if (stats.blanks > LIMITS.blanks) {
    throw new ApiError(413, 'LIMIT_EXCEEDED', `空位最多 ${LIMITS.blanks} 个`);
  }
}

function canonicalFromCreate(input: PromptCreateInput): { blocks: Block[]; rawTemplate: string } {
  if (input.blocks && input.blocks.length > 0) {
    const blocks = storageFromInputBlocks(input.blocks);
    assertBlankLimit(blocks);
    return { blocks, rawTemplate: render(blocks) };
  }
  const content = parse(input.rawTemplate);
  assertBlankLimit(content);
  return { blocks: toBlocks(content, newBlockId), rawTemplate: render(content) };
}

export async function createPrompt(
  ctx: TenantContext,
  input: PromptCreateInput,
): Promise<PromptDto> {
  await connectDB();
  const category = await findCategoryForMember(ctx, input.categoryId);
  const { blocks, rawTemplate } = canonicalFromCreate(input);

  const prompt = await PromptTemplate.create({
    workspaceId: ctx.workspaceId,
    categoryId: category._id,
    title: input.title,
    description: input.description ?? '',
    tags: input.tags ?? [],
    status: input.status ?? 'active',
    blocks,
    rawTemplate,
    rev: 1,
    createdBy: ctx.userId,
    updatedBy: ctx.userId,
  });

  await Category.updateOne(
    { _id: category._id, workspaceId: ctx.workspaceId },
    { $inc: { templateCount: 1 } },
  );

  return toPromptDto(prompt.toObject());
}

async function findPrompt(ctx: TenantContext, promptId: string): Promise<PromptDoc> {
  const prompt = (await PromptTemplate.findOne({
    _id: promptId,
    workspaceId: ctx.workspaceId,
    deletedAt: null,
  }).lean()) as PromptDoc | null;
  if (!prompt) throw new ApiError(404, 'NOT_FOUND');
  return prompt;
}

export async function getPrompt(ctx: TenantContext, promptId: string): Promise<PromptDto> {
  await connectDB();
  return toPromptDto(await findPrompt(ctx, promptId));
}

export type PromptListResult = {
  items: PromptSummaryDto[];
  nextCursor: string | null;
};

const SORT_FIELDS = {
  updatedAt: 'updatedAt',
  createdAt: 'createdAt',
  title: 'title',
  copyCount: 'copyCount',
} as const;

type SortField = keyof typeof SORT_FIELDS;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sortValue(prompt: PromptDoc, field: SortField): string {
  const value = prompt[field];
  if (value instanceof Date) return value.toISOString();
  return String(value ?? '');
}

function cursorFilter(field: SortField, value: string, id: string, order: 'asc' | 'desc') {
  const operator = order === 'asc' ? '$gt' : '$lt';
  const typedValue: unknown =
    field === 'updatedAt' || field === 'createdAt'
      ? new Date(value)
      : field === 'copyCount'
        ? Number(value)
        : value;

  return {
    $or: [
      { [field]: { [operator]: typedValue } },
      { [field]: typedValue, _id: { [operator]: id } },
    ],
  };
}

export async function listPrompts(
  ctx: TenantContext,
  query: {
    workspaceId: string;
    categoryId?: string;
    q?: string;
    includeChildren: boolean;
    sort?: SortField;
    order?: 'asc' | 'desc';
    cursor?: string;
    limit?: number;
  },
): Promise<PromptListResult> {
  await connectDB();

  const filters: Record<string, unknown>[] = [{ workspaceId: ctx.workspaceId, deletedAt: null }];

  if (query.categoryId) {
    const category = await findCategoryForMember(ctx, query.categoryId);
    if (query.includeChildren) {
      const ids = await collectCategoryIds(ctx.workspaceId, category);
      filters.push({ categoryId: { $in: ids } });
    } else {
      filters.push({ categoryId: category._id });
    }
  }

  if (query.q) {
    const pattern = new RegExp(escapeRegex(query.q), 'i');
    filters.push({ $or: [{ title: pattern }, { description: pattern }, { tags: pattern }] });
  }

  const field = query.sort ?? 'updatedAt';
  const order = query.order ?? 'desc';
  const limit = Math.min(query.limit ?? LIMITS.pageSize, LIMITS.maxPageSize);

  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    filters.push(cursorFilter(field, decoded.value, decoded.id, order));
  }

  const docs = (await PromptTemplate.find({ $and: filters })
    .sort({ [SORT_FIELDS[field]]: order === 'asc' ? 1 : -1, _id: order === 'asc' ? 1 : -1 })
    .limit(limit + 1)
    .lean()) as PromptDoc[];

  const hasMore = docs.length > limit;
  const items = docs.slice(0, limit);
  const last = items[items.length - 1];

  return {
    items: items.map(toPromptSummaryDto),
    nextCursor: hasMore && last ? encodeCursor(sortValue(last, field), last._id.toString()) : null,
  };
}

export async function patchPrompt(
  ctx: TenantContext,
  promptId: string,
  input: PromptUpdateInput,
): Promise<PromptDto> {
  await connectDB();
  const prompt = await findPrompt(ctx, promptId);
  if (input.rev !== prompt.rev) throw new ApiError(409, 'REV_CONFLICT');

  const updates: Record<string, unknown> = {};
  if (input.title !== undefined) updates.title = input.title;
  if (input.description !== undefined) updates.description = input.description;
  if (input.tags !== undefined) updates.tags = input.tags;
  if (input.status !== undefined) updates.status = input.status;
  updates.updatedAt = new Date();
  updates.updatedBy = ctx.userId;

  let nextCategoryId: string | null = null;
  if (input.categoryId !== undefined) {
    const category = await findCategoryForMember(ctx, input.categoryId);
    nextCategoryId = category._id.toString();
    updates.categoryId = category._id;
  }

  if (input.blocks !== undefined) {
    const blocks = storageFromInputBlocks(input.blocks);
    assertBlankLimit(blocks);
    updates.blocks = blocks;
    updates.rawTemplate = render(blocks);
  } else if (input.rawTemplate !== undefined) {
    const content = parse(input.rawTemplate, {
      meta: extractMeta((prompt.blocks ?? []) as Block[]),
    });
    assertBlankLimit(content);
    updates.blocks = toBlocks(content, newBlockId);
    updates.rawTemplate = render(content);
  }

  const updated = (await PromptTemplate.findOneAndUpdate(
    { _id: prompt._id, workspaceId: ctx.workspaceId, rev: input.rev, deletedAt: null },
    { $set: updates, $inc: { rev: 1 } },
    { new: true },
  ).lean()) as PromptDoc | null;

  if (!updated) {
    const exists = await PromptTemplate.exists({
      _id: prompt._id,
      workspaceId: ctx.workspaceId,
      deletedAt: null,
    });
    if (!exists) throw new ApiError(404, 'NOT_FOUND');
    throw new ApiError(409, 'REV_CONFLICT');
  }

  if (nextCategoryId && nextCategoryId !== prompt.categoryId.toString()) {
    await Category.updateOne(
      { _id: prompt.categoryId, workspaceId: ctx.workspaceId },
      { $inc: { templateCount: -1 } },
    );
    await Category.updateOne(
      { _id: nextCategoryId, workspaceId: ctx.workspaceId },
      { $inc: { templateCount: 1 } },
    );
  }

  return toPromptDto(updated);
}

export async function deletePrompt(ctx: TenantContext, promptId: string): Promise<void> {
  await connectDB();
  const result = await PromptTemplate.updateOne(
    { _id: promptId, workspaceId: ctx.workspaceId, deletedAt: null },
    {
      $set: { deletedAt: new Date(), updatedAt: new Date(), updatedBy: ctx.userId },
      $inc: { rev: 1 },
    },
  );
  if (result.matchedCount === 0) throw new ApiError(404, 'NOT_FOUND');

  const prompt = (await PromptTemplate.findOne({ _id: promptId, workspaceId: ctx.workspaceId })
    .select('categoryId')
    .lean()) as { categoryId: { toString(): string } } | null;
  if (prompt) {
    await Category.updateOne(
      { _id: prompt.categoryId, workspaceId: ctx.workspaceId },
      { $inc: { templateCount: -1 } },
    );
  }
}

export function compilePrompt(
  prompt: { blocks?: Array<Block | BlockContent> },
  values: Record<string, string> | undefined,
) {
  return compile(normalize(prompt.blocks ?? []), values ?? {});
}

export async function compilePromptById(
  ctx: TenantContext,
  promptId: string,
  values: Record<string, string> | undefined,
) {
  await connectDB();
  const prompt = await findPrompt(ctx, promptId);
  return compilePrompt(prompt, values);
}

/** 从模板 id 反查租户并校验成员身份；非成员/不存在一律 404。 */
export async function promptContext(promptId: string): Promise<TenantContext> {
  await connectDB();
  const prompt = await PromptTemplate.findOne({ _id: promptId, deletedAt: null })
    .select('workspaceId')
    .lean();
  if (!prompt) throw new ApiError(404, 'NOT_FOUND');
  return requireMembership(prompt.workspaceId.toString());
}
