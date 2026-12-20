import { NextResponse } from 'next/server';

import { parseOrThrow } from '@/lib/api/error';
import { assertSameOrigin, readJson, route } from '@/lib/api/handler';
import { toUserDto, toWorkspaceDto } from '@/lib/api/dto';
import { setSessionCookie } from '@/lib/auth/session-token';
import { registerUser } from '@/lib/auth/register';
import { registerSchema } from '@/lib/schemas/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/v1/auth/register（PLAN §5.2 / §9.3）：201 + 自动登录。 */
export const POST = route(async (request) => {
  assertSameOrigin(request);
  const input = parseOrThrow(registerSchema, await readJson(request));
  const { user, workspace } = await registerUser(input);

  const response = NextResponse.json(
    {
      user: toUserDto(user),
      workspace: toWorkspaceDto(workspace),
    },
    { status: 201 },
  );
  await setSessionCookie(response, {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    avatarColor: user.avatarColor,
  });
  return response;
});
