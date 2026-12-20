import { auth } from '@/auth';

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  avatarColor?: string;
};

/** 读取 Auth.js 会话；未登录返回 null。测试中整体 mock 本模块。 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  return {
    id,
    email: session.user.email ?? '',
    name: session.user.name ?? '',
    ...(session.user.avatarColor ? { avatarColor: session.user.avatarColor } : {}),
  };
}
