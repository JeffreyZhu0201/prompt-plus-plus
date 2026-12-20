import { ApiError, parseOrThrow } from '@/lib/api/error';
import {
  jsonResponse,
  noContentResponse,
  readJson,
  route,
  type RouteContext,
} from '@/lib/api/handler';
import { assertCanEdit } from '@/lib/auth/guards';
import { promptUpdateSchema } from '@/lib/schemas/prompt';
import { deletePrompt, getPrompt, patchPrompt, promptContext } from '@/lib/services/prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/** GET /api/v1/prompts/:id → {prompt}（含 blocks + rawTemplate） */
export const GET = route<Params>(async (_request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await promptContext(id);
  return jsonResponse({ prompt: await getPrompt(ctx, id) });
});

/** PATCH /api/v1/prompts/:id → {prompt}（rev+1）；缺 rev → 400，冲突 → 409 */
export const PATCH = route<Params>(async (request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await promptContext(id);
  assertCanEdit(ctx.role);

  const body = await readJson(request);
  if (
    typeof body !== 'object' ||
    body === null ||
    !('rev' in body) ||
    (body as { rev?: unknown }).rev === undefined
  ) {
    throw new ApiError(400, 'REV_REQUIRED');
  }

  const input = parseOrThrow(promptUpdateSchema, body);
  return jsonResponse({ prompt: await patchPrompt(ctx, id, input) });
});

/** DELETE /api/v1/prompts/:id（editor+，软删除）→ 204 */
export const DELETE = route<Params>(async (_request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await promptContext(id);
  assertCanEdit(ctx.role);
  await deletePrompt(ctx, id);
  return noContentResponse();
});
