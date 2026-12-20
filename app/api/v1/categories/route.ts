import { parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route } from '@/lib/api/handler';
import { assertCanEdit, requireMembership } from '@/lib/auth/guards';
import { buildQuery } from '@/lib/schemas/common';
import { categoryCreateSchema, categoryListQuerySchema } from '@/lib/schemas/category';
import { createCategory, listCategoryTree } from '@/lib/services/categories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/categories?workspaceId= → {tree} */
export const GET = route(async (request) => {
  const query = parseOrThrow(
    categoryListQuerySchema,
    buildQuery(new URL(request.url).searchParams),
  );
  await requireMembership(query.workspaceId);
  return jsonResponse({ tree: await listCategoryTree(query.workspaceId) });
});

/** POST /api/v1/categories（editor+）→ 201 {category} */
export const POST = route(async (request) => {
  const input = parseOrThrow(categoryCreateSchema, await readJson(request));
  const ctx = await requireMembership(input.workspaceId);
  assertCanEdit(ctx.role);
  return jsonResponse({ category: await createCategory(ctx, input) }, 201);
});
