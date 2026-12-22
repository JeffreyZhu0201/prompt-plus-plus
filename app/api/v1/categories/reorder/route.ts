import { parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route } from '@/lib/api/handler';
import { assertCanEdit, requireMembership } from '@/lib/auth/guards';
import { categoryReorderSchema } from '@/lib/schemas/category';
import { reorderCategories } from '@/lib/services/categories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/categories/reorder（editor+）→ {items:[{id, sortOrder}]}
 * 同父级分类批量重排；`orderedIds` 必须恰好包含该父级全部未删除分类。
 */
export const POST = route(async (request) => {
  const input = parseOrThrow(categoryReorderSchema, await readJson(request));
  const ctx = await requireMembership(input.workspaceId);
  assertCanEdit(ctx.role);
  return jsonResponse(await reorderCategories(ctx, input));
});
