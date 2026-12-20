import type { Role } from '@/lib/db/models/constants';
import { connectDB } from '@/lib/db/mongoose';
import { Membership } from '@/lib/db/models';

import { ApiError } from '@/lib/api/error';

import { getSessionUser, type SessionUser } from './session';

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export function isObjectIdString(value: string): boolean {
  return OBJECT_ID_PATTERN.test(value);
}

export function assertObjectIdString(value: string): void {
  // 格式非法与跨租户同样返回 404，不泄露资源存在性
  if (!isObjectIdString(value)) throw new ApiError(404, 'NOT_FOUND');
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED');
  return user;
}

export type TenantContext = {
  user: SessionUser;
  userId: string;
  workspaceId: string;
  role: Role;
};

/**
 * 校验成员身份（PLAN §9.4）：
 * - 未登录 → 401；
 * - 非成员 / 不存在 / 跨租户 → 一律 404（不返回 403，避免枚举资源）。
 */
export async function requireMembership(workspaceId: string): Promise<TenantContext> {
  const user = await requireUser();
  assertObjectIdString(workspaceId);

  await connectDB();
  const membership = await Membership.findOne({
    workspaceId,
    userId: user.id,
  }).lean();

  if (!membership) throw new ApiError(404, 'NOT_FOUND');

  return { user, userId: user.id, workspaceId, role: membership.role };
}

/** editor 及以上可写；viewer → 403（PLAN §5.4）。 */
export function assertCanEdit(role: Role): void {
  if (role !== 'owner' && role !== 'editor') throw new ApiError(403, 'FORBIDDEN');
}

export function assertOwner(role: Role): void {
  if (role !== 'owner') throw new ApiError(403, 'FORBIDDEN');
}
