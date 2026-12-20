import { NextResponse } from 'next/server';

import { assertSameOrigin, route } from '@/lib/api/handler';
import { clearSessionCookie } from '@/lib/auth/session-token';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/v1/auth/logout：清除会话 cookie，204。 */
export const POST = route(async (request) => {
  assertSameOrigin(request);
  const response = new NextResponse(null, {
    status: 204,
    headers: { 'cache-control': 'no-store' },
  });
  clearSessionCookie(response);
  return response;
});
