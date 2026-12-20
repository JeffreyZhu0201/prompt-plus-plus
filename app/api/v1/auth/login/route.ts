import { NextResponse } from 'next/server';

import { ApiError, parseOrThrow } from '@/lib/api/error';
import { assertSameOrigin, readJson, route } from '@/lib/api/handler';
import { toUserDto } from '@/lib/api/dto';
import { authenticateCredentials } from '@/lib/auth/authenticate';
import { getClientIp } from '@/lib/auth/ip';
import { consumeLoginAttempt } from '@/lib/auth/rate-limit';
import { setSessionCookie } from '@/lib/auth/session-token';
import { connectDB } from '@/lib/db/mongoose';
import { User } from '@/lib/db/models';
import { loginSchema } from '@/lib/schemas/auth';
import { listWorkspacesForUser } from '@/lib/services/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/v1/auth/login：200 + 会话 cookie；429 + Retry-After。 */
export const POST = route(async (request) => {
  assertSameOrigin(request);
  const input = parseOrThrow(loginSchema, await readJson(request));

  const rate = consumeLoginAttempt(getClientIp(request), input.email);
  if (!rate.allowed) {
    throw new ApiError(429, 'RATE_LIMITED', undefined, {
      retryAfterSeconds: rate.retryAfterSeconds,
    });
  }

  const authenticated = await authenticateCredentials(input);
  if (!authenticated) throw new ApiError(401, 'INVALID_CREDENTIALS');

  await connectDB();
  const user = await User.findById(authenticated.id).lean();
  if (!user) throw new ApiError(401, 'INVALID_CREDENTIALS');

  const workspaces = await listWorkspacesForUser(authenticated.id);
  const response = NextResponse.json({
    user: toUserDto(user),
    workspaces,
    redirectTo: workspaces[0] ? `/w/${workspaces[0].slug}` : '/',
  });
  await setSessionCookie(response, {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    avatarColor: user.avatarColor,
  });
  return response;
});
