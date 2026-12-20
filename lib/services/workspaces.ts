import { customAlphabet } from 'nanoid';

import type { Role } from '@/lib/db/models/constants';
import { Workspace, Membership } from '@/lib/db/models';
import type { IWorkspace } from '@/lib/db/models';
import { connectDB } from '@/lib/db/mongoose';
import { ApiError } from '@/lib/api/error';

const randomSlugPart = customAlphabet('abcdefghijklmnopqrstuvwxyz0123456789', 8);

function workspaceSlug(): string {
  return `ws-${randomSlugPart()}`;
}

function isDuplicateSlug(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000 &&
    Boolean((error as { keyPattern?: Record<string, unknown> }).keyPattern?.slug)
  );
}

export type WorkspaceListItem = {
  id: string;
  name: string;
  slug: string;
  role: Role;
};

/** 当前用户的工作区列表（/me、/workspaces、登录响应共用）。 */
export async function listWorkspacesForUser(userId: string): Promise<WorkspaceListItem[]> {
  await connectDB();
  const memberships = await Membership.find({ userId }).lean();
  if (memberships.length === 0) return [];

  const workspaces = await Workspace.find({
    _id: { $in: memberships.map((item) => item.workspaceId) },
    archivedAt: null,
  }).lean();

  const byId = new Map(workspaces.map((workspace) => [workspace._id.toString(), workspace]));

  return memberships
    .map((membership) => {
      const workspace = byId.get(membership.workspaceId.toString());
      if (!workspace) return null;
      return {
        id: workspace._id.toString(),
        name: workspace.name,
        slug: workspace.slug,
        role: membership.role,
      };
    })
    .filter((item): item is WorkspaceListItem => item !== null);
}

/** 新建工作区 + owner 成员（POST /workspaces）。 */
export async function createWorkspaceForUser(
  userId: string,
  name: string,
): Promise<{ workspace: IWorkspace & { _id: { toString(): string } }; role: Role }> {
  await connectDB();
  let workspace: (IWorkspace & { _id: { toString(): string } }) | null = null;

  for (let attempt = 0; attempt < 5 && !workspace; attempt += 1) {
    try {
      workspace = (await Workspace.create({
        name,
        slug: workspaceSlug(),
        ownerId: userId,
        isPersonal: true,
      })) as unknown as IWorkspace & { _id: { toString(): string } };
    } catch (error) {
      if (!isDuplicateSlug(error)) throw error;
    }
  }
  if (!workspace) throw new ApiError(500, 'INTERNAL', '工作区创建失败，请稍后重试');

  await Membership.create({ workspaceId: workspace._id, userId, role: 'owner' });
  return { workspace, role: 'owner' };
}
