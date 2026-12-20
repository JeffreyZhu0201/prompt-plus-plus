import { parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route } from '@/lib/api/handler';
import { assertCanEdit, requireMembership } from '@/lib/auth/guards';
import { buildQuery } from '@/lib/schemas/common';
import { promptCreateSchema, promptListQuerySchema } from '@/lib/schemas/prompt';
import { createPrompt, listPrompts } from '@/lib/services/prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/prompts?workspaceId=… → {items, nextCursor} */
export const GET = route(async (request) => {
  const query = parseOrThrow(promptListQuerySchema, buildQuery(new URL(request.url).searchParams));
  const ctx = await requireMembership(query.workspaceId);
  return jsonResponse(await listPrompts(ctx, query));
});

/** POST /api/v1/prompts（editor+）→ 201 {prompt} */
export const POST = route(async (request) => {
  const input = parseOrThrow(promptCreateSchema, await readJson(request));
  const ctx = await requireMembership(input.workspaceId);
  assertCanEdit(ctx.role);
  return jsonResponse({ prompt: await createPrompt(ctx, input) }, 201);
});
