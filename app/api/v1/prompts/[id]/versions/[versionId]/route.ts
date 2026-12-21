import { jsonResponse, noContentResponse, route, type RouteContext } from '@/lib/api/handler';
import { assertCanEdit } from '@/lib/auth/guards';
import { promptContext } from '@/lib/services/prompts';
import { deleteVersionForMember, getVersionForMember } from '@/lib/services/versions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string; versionId: string };

/** GET /api/v1/prompts/:id/versions/:versionId → {version}（只读快照；无 restore） */
export const GET = route<Params>(async (_request, context: RouteContext<Params>) => {
  const { id, versionId } = await context.params;
  const ctx = await promptContext(id);
  return jsonResponse({ version: await getVersionForMember(ctx, id, versionId) });
});

/** DELETE /api/v1/prompts/:id/versions/:versionId（owner / editor）→ 204 软删除 */
export const DELETE = route<Params>(async (_request, context: RouteContext<Params>) => {
  const { id, versionId } = await context.params;
  const ctx = await promptContext(id);
  assertCanEdit(ctx.role);
  await deleteVersionForMember(ctx, id, versionId);
  return noContentResponse();
});
