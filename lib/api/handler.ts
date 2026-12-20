import { randomUUID } from 'node:crypto';

import { ApiError, apiErrorBody, isApiError } from './error';

/**
 * Route Handler 基础设施：
 * - 每个请求生成 traceId，错误响应带头 `x-trace-id`（不返回堆栈）；
 * - 写操作做同源检查（Auth.js 之外的第二道 CSRF 防线）；
 * - `force-dynamic` / `nodejs` 由各 route 文件显式声明。
 */

export type RouteContext<T extends Record<string, string> = Record<string, never>> = {
  params: Promise<T>;
};

type RouteHandler<T extends Record<string, string>> = (
  request: Request,
  context: RouteContext<T>,
) => Promise<Response>;

export function route<T extends Record<string, string> = Record<string, never>>(
  handler: RouteHandler<T>,
): (request: Request, context: RouteContext<T>) => Promise<Response> {
  return async (request, context) => {
    const traceId = randomUUID();
    try {
      return await handler(request, context);
    } catch (error) {
      return errorResponse(error, traceId);
    }
  };
}

export function errorResponse(error: unknown, traceId: string = randomUUID()): Response {
  if (isApiError(error)) return apiResponse(error, traceId);

  // 未知错误：服务端只记录摘要；客户端只拿到 INTERNAL，不含堆栈
  console.error(
    JSON.stringify({
      level: 'error',
      traceId,
      message: error instanceof Error ? error.message : String(error),
    }),
  );
  return apiResponse(new ApiError(500, 'INTERNAL'), traceId);
}

function apiResponse(error: ApiError, traceId: string): Response {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-trace-id': traceId,
  });
  if (error.retryAfterSeconds !== undefined) {
    headers.set('retry-after', String(error.retryAfterSeconds));
  }
  return new Response(JSON.stringify(apiErrorBody(error)), { status: error.status, headers });
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export function noContentResponse(): Response {
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, 'VALIDATION_FAILED', '请求体必须是合法 JSON');
  }
}

/**
 * 同源检查：浏览器跨站写请求必带 Origin；缺失 Origin 的非浏览器请求放行。
 * 与 Host / x-forwarded-host 比对，失败 403。
 */
export function assertSameOrigin(request: Request): void {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const origin = request.headers.get('origin');
  if (!origin) return;

  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? undefined;
  if (!host) return;

  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch {
    originHost = '';
  }
  if (originHost !== host) {
    throw new ApiError(403, 'FORBIDDEN', '跨站请求被拒绝');
  }
}
