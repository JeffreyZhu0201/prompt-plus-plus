import { parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route, type RouteContext } from '@/lib/api/handler';
import { compileSchema } from '@/lib/schemas/prompt';
import { compilePromptById, promptContext } from '@/lib/services/prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/** POST /api/v1/prompts/:id/compile → {compiledText, missing, charCount, warnings} */
export const POST = route<Params>(async (request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await promptContext(id);
  const input = parseOrThrow(compileSchema, await readJson(request));
  return jsonResponse(await compilePromptById(ctx, id, input.values));
});
