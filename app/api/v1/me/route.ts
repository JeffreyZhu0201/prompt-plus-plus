import { ApiError, parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route } from '@/lib/api/handler';
import { toUserDto } from '@/lib/api/dto';
import { requireUser } from '@/lib/auth/guards';
import { connectDB } from '@/lib/db/mongoose';
import { User } from '@/lib/db/models';
import { mePatchSchema } from '@/lib/schemas/me';
import { listWorkspacesForUser } from '@/lib/services/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/me → {user, workspaces, preferences}。 */
export const GET = route(async () => {
  const sessionUser = await requireUser();
  await connectDB();
  const user = await User.findById(sessionUser.id).lean();
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED');

  return jsonResponse({
    user: toUserDto(user),
    workspaces: await listWorkspacesForUser(sessionUser.id),
    preferences: { theme: user.theme, bodySize: user.bodySize },
  });
});

/** PATCH /api/v1/me → {user}。 */
export const PATCH = route(async (request) => {
  const sessionUser = await requireUser();
  const input = parseOrThrow(mePatchSchema, await readJson(request));

  await connectDB();
  const user = await User.findByIdAndUpdate(
    sessionUser.id,
    { $set: input },
    { new: true, runValidators: true },
  ).lean();
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED');

  return jsonResponse({ user: toUserDto(user) });
});
