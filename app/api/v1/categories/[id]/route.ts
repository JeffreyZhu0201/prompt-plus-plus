import { parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route, type RouteContext } from '@/lib/api/handler';
import { assertCanEdit } from '@/lib/auth/guards';
import { buildQuery } from '@/lib/schemas/common';
import { categoryDeleteQuerySchema, categoryPatchSchema } from '@/lib/schemas/category';
import { categoryContext, deleteCategory, patchCategory } from '@/lib/services/categories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/** PATCH /api/v1/categories/:id（editor+）→ {category} */
export const PATCH = route<Params>(async (request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await categoryContext(id);
  assertCanEdit(ctx.role);

  const input = parseOrThrow(categoryPatchSchema, await readJson(request));
  return jsonResponse({ category: await patchCategory(ctx, id, input) });
});

/** DELETE /api/v1/categories/:id?strategy=reparent|archive（editor+） */
export const DELETE = route<Params>(async (request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await categoryContext(id);
  assertCanEdit(ctx.role);

  const query = parseOrThrow(
    categoryDeleteQuerySchema,
    buildQuery(new URL(request.url).searchParams),
  );
  return jsonResponse(await deleteCategory(ctx, id, query.strategy));
});
