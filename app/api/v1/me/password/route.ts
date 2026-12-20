import { ApiError, parseOrThrow } from '@/lib/api/error';
import { noContentResponse, readJson, route } from '@/lib/api/handler';
import { requireUser } from '@/lib/auth/guards';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { connectDB } from '@/lib/db/mongoose';
import { User } from '@/lib/db/models';
import { passwordChangeSchema } from '@/lib/schemas/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/v1/me/password → 204；当前密码错误返回 400。 */
export const POST = route(async (request) => {
  const sessionUser = await requireUser();
  const input = parseOrThrow(passwordChangeSchema, await readJson(request));

  await connectDB();
  const user = await User.findById(sessionUser.id).select('+passwordHash').lean();
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED');

  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw new ApiError(400, 'VALIDATION_FAILED', '当前密码不正确', {
      fields: { currentPassword: '当前密码不正确' },
    });
  }

  await User.updateOne(
    { _id: user._id },
    { $set: { passwordHash: await hashPassword(input.newPassword) } },
  );
  return noContentResponse();
});
