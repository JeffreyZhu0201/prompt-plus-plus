import { parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route } from '@/lib/api/handler';
import { assertCanEdit, requireMembership } from '@/lib/auth/guards';
import { promptReorderSchema } from '@/lib/schemas/prompt';
import { reorderPrompts } from '@/lib/services/prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/prompts/reorder（editor+）→ {items:[{id, sortOrder}]}
 * 同分类内模板批量手动排序；`orderedIds` 必须恰好包含该分类全部未删除模板。
 */
export const POST = route(async (request) => {
  const input = parseOrThrow(promptReorderSchema, await readJson(request));
  const ctx = await requireMembership(input.workspaceId);
  assertCanEdit(ctx.role);
  return jsonResponse(await reorderPrompts(ctx, input));
});
