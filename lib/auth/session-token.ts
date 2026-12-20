import { decode, encode } from 'next-auth/jwt';
import type { NextResponse } from 'next/server';

/**
 * Auth.js 兼容的 JWT 会话（PLAN §9.2）。
 *
 * 登录接口由我们自己返回 JSON，因此用 `@auth/core/jwt` 的 encode 生成
 * 与 Auth.js 完全一致的会话 token（salt = cookie 名），再由 `auth()` 解码。
 * 这样既能返回 429/401 等明确状态码，又不脱离 Auth.js 的会话体系。
 */

export const SESSION_MAX_AGE = 30 * 24 * 60 * 60; // 30d
export const SESSION_UPDATE_AGE = 24 * 60 * 60; // 24h

export function secureCookiesEnabled(): boolean {
  const url = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? '';
  return url.startsWith('https:');
}

export const SESSION_COOKIE_NAME = secureCookiesEnabled()
  ? '__Secure-authjs.session-token'
  : 'authjs.session-token';

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
  secure: secureCookiesEnabled(),
  maxAge: SESSION_MAX_AGE,
};

export type SessionUserPayload = {
  id: string;
  email: string;
  name: string;
  avatarColor?: string;
};

export function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET is not set');
  return secret;
}

export async function createSessionToken(user: SessionUserPayload): Promise<string> {
  return encode({
    token: {
      sub: user.id,
      id: user.id,
      email: user.email,
      name: user.name,
      ...(user.avatarColor ? { avatarColor: user.avatarColor } : {}),
    },
    secret: getAuthSecret(),
    salt: SESSION_COOKIE_NAME,
    maxAge: SESSION_MAX_AGE,
  });
}

export async function readSessionToken(token: string): Promise<SessionUserPayload | null> {
  try {
    const payload = await decode({
      token,
      secret: getAuthSecret(),
      salt: SESSION_COOKIE_NAME,
    });
    if (!payload) return null;
    const id = (payload.id ?? payload.sub) as string | undefined;
    if (!id) return null;
    return {
      id,
      email: (payload.email as string | undefined) ?? '',
      name: (payload.name as string | undefined) ?? '',
      avatarColor: payload.avatarColor as string | undefined,
    };
  } catch {
    return null;
  }
}

type CookieWriter = Pick<NextResponse, 'cookies'>;

export async function setSessionCookie(response: CookieWriter, user: SessionUserPayload) {
  const token = await createSessionToken(user);
  response.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions);
  return token;
}

export function clearSessionCookie(response: CookieWriter) {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    ...sessionCookieOptions,
    maxAge: 0,
  });
}
