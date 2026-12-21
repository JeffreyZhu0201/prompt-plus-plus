import { ApiError, parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route, type RouteContext } from '@/lib/api/handler';
import { consumeCopyAttempt } from '@/lib/auth/rate-limit';
import { copyCreateSchema } from '@/lib/schemas/prompt';
import { createCopy } from '@/lib/services/copies';
import { promptContext } from '@/lib/services/prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/**
 * POST /api/v1/prompts/:id/copies（仅「存档并复制」调用；成员均可）。
 * - rev 不匹配 → 409 REV_CONFLICT；
 * - 内容与最新未删除版本相同 → 200 { deduped: true, ... }（只写 CopyEvent 并计数）；
 * - 内容有变化 → 201 { deduped: false, version, ... }（新建不可变 PromptVersion）；
 * - 限流 20 次/分钟/用户 → 429 + Retry-After。
 */
export const POST = route<Params>(async (request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await promptContext(id);

  const limit = consumeCopyAttempt(ctx.userId);
  if (!limit.allowed) {
    throw new ApiError(429, 'RATE_LIMITED', '复制过于频繁，请稍后再试', {
      retryAfterSeconds: limit.retryAfterSeconds,
    });
  }

  const input = parseOrThrow(copyCreateSchema, await readJson(request));
  const result = await createCopy(ctx, id, input);
  return jsonResponse(result.body, result.status);
});
