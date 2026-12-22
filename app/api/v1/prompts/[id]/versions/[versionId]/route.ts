import { parseOrThrow } from '@/lib/api/error';
import {
  jsonResponse,
  noContentResponse,
  readJson,
  route,
  type RouteContext,
} from '@/lib/api/handler';
import { assertCanEdit } from '@/lib/auth/guards';
import { versionPatchSchema } from '@/lib/schemas/prompt';
import { promptContext } from '@/lib/services/prompts';
import {
  deleteVersionForMember,
  getVersionForMember,
  patchVersionForMember,
} from '@/lib/services/versions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; versionId: string };

/** GET /api/v1/prompts/:id/versions/:versionId → {version}（只读快照；无 restore） */
export const GET = route<Params>(async (_request, context: RouteContext<Params>) => {
  const { id, versionId } = await context.params;
  const ctx = await promptContext(id);
  return jsonResponse({ version: await getVersionForMember(ctx, id, versionId) });
});

/**
 * PATCH /api/v1/prompts/:id/versions/:versionId（owner / editor）→ {version}
 * 编辑快照 blocks/values（需 rev 乐观锁）；只改该历史快照，不改模板/latest，不产生新版本。
 */
export const PATCH = route<Params>(async (request, context: RouteContext<Params>) => {
  const { id, versionId } = await context.params;
  const ctx = await promptContext(id);
  assertCanEdit(ctx.role);
  const input = parseOrThrow(versionPatchSchema, await readJson(request));
  return jsonResponse({ version: await patchVersionForMember(ctx, id, versionId, input) });
});

/** DELETE /api/v1/prompts/:id/versions/:versionId（owner / editor）→ 204 软删除 */
export const DELETE = route<Params>(async (_request, context: RouteContext<Params>) => {
  const { id, versionId } = await context.params;
  const ctx = await promptContext(id);
  assertCanEdit(ctx.role);
  await deleteVersionForMember(ctx, id, versionId);
  return noContentResponse();
});
