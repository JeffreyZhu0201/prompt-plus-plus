import { parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route, type RouteContext } from '@/lib/api/handler';
import { assertCanEdit } from '@/lib/auth/guards';
import { promptDuplicateSchema } from '@/lib/schemas/prompt';
import { duplicatePrompt, promptContext } from '@/lib/services/prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/**
 * POST /api/v1/prompts/:id/duplicate（owner / editor）→ 201 {prompt}。
 * 复制模板；可选 title / description / rawTemplate / blocks / tags 覆盖正文
 * （409 冲突「另存副本」用本地草稿覆盖，不触碰原模板）。
 */
export const POST = route<Params>(async (request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await promptContext(id);
  assertCanEdit(ctx.role);
  const input = parseOrThrow(promptDuplicateSchema, await readJson(request));
  return jsonResponse({ prompt: await duplicatePrompt(ctx, id, input) }, 201);
});
