import { ApiError } from '@/lib/api/error';
import { toVersionSummaryDto, type VersionSummaryDto } from '@/lib/api/dto';
import { decodeCursor, encodeCursor } from '@/lib/api/pagination';
import { connectDB } from '@/lib/db/mongoose';
import { PromptTemplate, PromptVersion } from '@/lib/db/models';
import { LIMITS } from '@/lib/limits';

import type { TenantContext } from '@/lib/auth/guards';

/**
 * 版本读取（PLAN §5.2 / §5.3）。
 * M1 已实现单版本读取；M2 为第 4 列补充只读的版本列表（不含 compiledText）。
 * 版本不可变，写入（存档）属于 M3。
 */
export async function getVersionForMember(
  ctx: TenantContext,
  templateId: string,
  versionId: string,
): Promise<VersionSummaryDto> {
  await connectDB();
  const template = await PromptTemplate.exists({
    _id: templateId,
    workspaceId: ctx.workspaceId,
    deletedAt: null,
  });
  if (!template) throw new ApiError(404, 'NOT_FOUND');

  const version = await PromptVersion.findOne({ _id: versionId, templateId }).lean();
  if (!version) throw new ApiError(404, 'NOT_FOUND');
  return toVersionSummaryDto(version);
}

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export type VersionListResult = {
  items: VersionSummaryDto[];
  nextCursor: string | null;
};

/** GET /api/v1/prompts/:id/versions：按 createdAt 倒序的游标分页。 */
export async function listVersionsForMember(
  ctx: TenantContext,
  templateId: string,
  query: { cursor?: string; limit?: number },
): Promise<VersionListResult> {
  await connectDB();
  const template = await PromptTemplate.exists({
    _id: templateId,
    workspaceId: ctx.workspaceId,
    deletedAt: null,
  });
  if (!template) throw new ApiError(404, 'NOT_FOUND');

  const limit = Math.min(query.limit ?? LIMITS.pageSize, LIMITS.maxPageSize);
  const filters: Record<string, unknown>[] = [{ templateId, workspaceId: ctx.workspaceId }];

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
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = docs.length > limit;
  const items = docs.slice(0, limit);
  const last = items[items.length - 1];

  return {
    items: items.map(toVersionSummaryDto),
    nextCursor:
      hasMore && last?.createdAt
        ? encodeCursor(new Date(last.createdAt).toISOString(), last._id.toString())
        : null,
  };
}
