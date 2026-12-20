import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';

import { authenticateCredentials } from '@/lib/auth/authenticate';
import { getClientIp } from '@/lib/auth/ip';
import { consumeLoginAttempt } from '@/lib/auth/rate-limit';
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE,
  SESSION_UPDATE_AGE,
  sessionCookieOptions,
} from '@/lib/auth/session-token';
import { loginSchema } from '@/lib/schemas/auth';

/**
 * Auth.js v5（PLAN §9）：Credentials + JWT。
 *
 * - 会话 30 天、24 小时滚动刷新；httpOnly / secure(prod) / sameSite=lax；
 * - authorize 内再兜一层登录限流，防止绕过 /api/v1/auth/login 直连
 *   `/api/auth/callback/credentials`；
 * - 登录/注册/退出接口见 app/api/v1/auth/*。
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  trustHost: true,
  session: {
    strategy: 'jwt',
    maxAge: SESSION_MAX_AGE,
    updateAge: SESSION_UPDATE_AGE,
  },
  pages: {
    signIn: '/login',
    error: '/login',
  },
  cookies: {
    sessionToken: {
      name: SESSION_COOKIE_NAME,
      options: sessionCookieOptions,
    },
  },
  providers: [
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: '邮箱', type: 'email' },
        password: { label: '密码', type: 'password' },
      },
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const rate = consumeLoginAttempt(getClientIp(request), parsed.data.email);
        if (!rate.allowed) return null;

        const user = await authenticateCredentials(parsed.data);
        if (!user) return null;
        return {
          id: user.id,
          email: user.email,
          name: user.name,
          avatarColor: user.avatarColor,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        if (user.avatarColor) token.avatarColor = user.avatarColor;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = (token.id ?? token.sub) as string;
      if (token.avatarColor) session.user.avatarColor = token.avatarColor;
      return session;
    },
  },
});
