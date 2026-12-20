import { ApiError } from '@/lib/api/error';
import { toVersionSummaryDto, type VersionSummaryDto } from '@/lib/api/dto';
import { connectDB } from '@/lib/db/mongoose';
import { PromptTemplate, PromptVersion } from '@/lib/db/models';

import type { TenantContext } from '@/lib/auth/guards';

/**
 * 版本读取（PLAN §5.3）。M1 不暴露 HTTP 端点（M3 才需要历史预览），
 * 但服务层先行实现，用于隔离测试与后续 M3 复用。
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
