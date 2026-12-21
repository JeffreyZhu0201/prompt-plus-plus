import { parseOrThrow } from '@/lib/api/error';
import { jsonResponse, route, type RouteContext } from '@/lib/api/handler';
import { buildQuery } from '@/lib/schemas/common';
import { versionListQuerySchema } from '@/lib/schemas/prompt';
import { promptContext } from '@/lib/services/prompts';
import { listVersionsForMember } from '@/lib/services/versions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/** GET /api/v1/prompts/:id/versions?limit&cursor → {items, nextCursor}（只读快照摘要） */
export const GET = route<Params>(async (request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await promptContext(id);
  const query = parseOrThrow(versionListQuerySchema, buildQuery(new URL(request.url).searchParams));
  return jsonResponse(await listVersionsForMember(ctx, id, query));
});
