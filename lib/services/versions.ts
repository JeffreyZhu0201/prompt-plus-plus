import { Types } from 'mongoose';

import { ApiError } from '@/lib/api/error';
import {
  toVersionDetailDto,
  toVersionSummaryDto,
  type VersionDetailDto,
  type VersionSummaryDto,
} from '@/lib/api/dto';
import { decodeCursor, encodeCursor } from '@/lib/api/pagination';
import { connectDB } from '@/lib/db/mongoose';
import { CopyEvent, PromptTemplate, PromptVersion } from '@/lib/db/models';
import { LIMITS } from '@/lib/limits';

import type { TenantContext } from '@/lib/auth/guards';

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

/**
 * 版本读取与软删除（PLAN §4.5 / §5.3）。
 *
 * - 版本内容不可变，无 restore / 回写模板接口；
 * - 单版本与列表只读；删除为软删除（`deletedAt`），版本编号永不复用；
 * - 列表与详情都过滤 `deletedAt: null`，并附带每个快照被存档命中的次数。
 */

async function findTemplateForMember(
  ctx: TenantContext,
  templateId: string,
): Promise<{ _id: Types.ObjectId }> {
  if (!OBJECT_ID_PATTERN.test(templateId)) throw new ApiError(404, 'NOT_FOUND');
  const template = await PromptTemplate.findOne({
    _id: templateId,
    workspaceId: ctx.workspaceId,
    deletedAt: null,
  })
    .select('_id')
    .lean();
  if (!template) throw new ApiError(404, 'NOT_FOUND');
  return template as { _id: Types.ObjectId };
}

async function usageCounts(
  templateObjectId: Types.ObjectId,
  versionIds: Types.ObjectId[],
): Promise<Map<string, number>> {
  if (versionIds.length === 0) return new Map();
  const rows = await CopyEvent.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { templateId: templateObjectId, versionId: { $in: versionIds } } },
    { $group: { _id: '$versionId', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [row._id.toString(), row.count]));
}

export async function countVersionUsage(
  templateObjectId: Types.ObjectId,
  versionObjectId: Types.ObjectId,
): Promise<number> {
  return CopyEvent.countDocuments({ templateId: templateObjectId, versionId: versionObjectId });
}

/**
 * GET /api/v1/prompts/:id/versions/:versionId：
 * 单条只读快照（blocks + values + compiledText + contentHash），跨租户/已删除 404。
 */
export async function getVersionForMember(
  ctx: TenantContext,
  templateId: string,
  versionId: string,
): Promise<VersionDetailDto> {
  await connectDB();
  const template = await findTemplateForMember(ctx, templateId);
  if (!OBJECT_ID_PATTERN.test(versionId)) throw new ApiError(404, 'NOT_FOUND');

  const version = await PromptVersion.findOne({
    _id: versionId,
    templateId: template._id,
    workspaceId: ctx.workspaceId,
    deletedAt: null,
  }).lean();
  if (!version) throw new ApiError(404, 'NOT_FOUND');

  const useCount = await countVersionUsage(template._id, version._id as Types.ObjectId);
  return toVersionDetailDto(version, useCount);
}

export type VersionListResult = {
  items: VersionSummaryDto[];
  nextCursor: string | null;
};

/** GET /api/v1/prompts/:id/versions：按 createdAt 倒序的游标分页（不含 compiledText）。 */
export async function listVersionsForMember(
  ctx: TenantContext,
  templateId: string,
  query: { cursor?: string; limit?: number },
): Promise<VersionListResult> {
  await connectDB();
  const template = await findTemplateForMember(ctx, templateId);

  const limit = Math.min(query.limit ?? LIMITS.pageSize, LIMITS.maxPageSize);
  const filters: Record<string, unknown>[] = [
    { templateId: template._id, workspaceId: ctx.workspaceId, deletedAt: null },
  ];

  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    if (!OBJECT_ID_PATTERN.test(decoded.id) || Number.isNaN(Date.parse(decoded.value))) {
      throw new ApiError(400, 'VALIDATION_FAILED', 'cursor 无效', {
        fields: { cursor: 'cursor 无效' },
      });
    }
    const createdAt = new Date(decoded.value);
    filters.push({
      $or: [{ createdAt: { $lt: createdAt } }, { createdAt, _id: { $lt: decoded.id } }],
    });
  }

  const docs = await PromptVersion.find({ $and: filters })
    .select('-compiledText -contentHash')
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = docs.length > limit;
  const items = docs.slice(0, limit);
  const last = items[items.length - 1];
  const counts = await usageCounts(
    template._id,
    items.map((item) => item._id as Types.ObjectId),
  );

  return {
    items: items.map((item) => toVersionSummaryDto(item, counts.get(String(item._id)) ?? 0)),
    nextCursor:
      hasMore && last?.createdAt
        ? encodeCursor(new Date(last.createdAt).toISOString(), last._id.toString())
        : null,
  };
}

/**
 * DELETE /api/v1/prompts/:id/versions/:versionId（owner / editor）：
 * 软删除（deletedAt），不释放 versionNo；已删除/不存在/跨租户一律 404。
 */
export async function deleteVersionForMember(
  ctx: TenantContext,
  templateId: string,
  versionId: string,
): Promise<void> {
  await connectDB();
  const template = await findTemplateForMember(ctx, templateId);
  if (!OBJECT_ID_PATTERN.test(versionId)) throw new ApiError(404, 'NOT_FOUND');

  const result = await PromptVersion.updateOne(
    {
      _id: versionId,
      templateId: template._id,
      workspaceId: ctx.workspaceId,
      deletedAt: null,
    },
    { $set: { deletedAt: new Date() } },
  );
  if (result.matchedCount === 0) throw new ApiError(404, 'NOT_FOUND');
}
