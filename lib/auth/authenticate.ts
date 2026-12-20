import { connectDB } from '@/lib/db/mongoose';
import { User } from '@/lib/db/models';

import { equalizeTiming, verifyPassword } from './password';

/**
 * 邮箱 + 密码认证（登录接口与 Auth.js Credentials 共用）。
 * 失败统一返回 null，不区分「用户不存在」与「密码错误」。
 */
export type AuthenticatedUser = {
  id: string;
  email: string;
  name: string;
  avatarColor: string;
};

export async function authenticateCredentials(input: {
  email: string;
  password: string;
}): Promise<AuthenticatedUser | null> {
  await connectDB();
  const user = await User.findOne({ email: input.email }).select('+passwordHash').lean();

  if (!user || user.status !== 'active') {
    await equalizeTiming(input.password);
    return null;
  }

  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) return null;

  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });

  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    avatarColor: user.avatarColor,
  };
}
