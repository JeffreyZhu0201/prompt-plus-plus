import type { Types } from 'mongoose';
import { customAlphabet } from 'nanoid';

import { ApiError } from '@/lib/api/error';
import { hashPassword } from '@/lib/auth/password';
import { connectDB } from '@/lib/db/mongoose';
import { Category, Membership, PromptTemplate, User, Workspace } from '@/lib/db/models';
import type { IUser, IWorkspace } from '@/lib/db/models';
import { installBuiltinTemplates } from '@/lib/seed/install';
import type { RegisterInput } from '@/lib/schemas/auth';

/**
 * 注册 + 租户初始化（PLAN §9.3）。
 *
 * 顺序：User → Workspace → Membership → 3 个分类 → settings.defaultCategoryId。
 * 任一步失败按相反顺序补偿删除，返回 500，不留半初始化账号。
 * 无事务（单节点 Mongo），唯一索引兜底并发注册。
 */

export const DEFAULT_CATEGORIES = [
  { name: '我的模板', sortOrder: 100 },
  { name: '写作', sortOrder: 200 },
  { name: '工作', sortOrder: 300 },
] as const;

const SLUG_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const randomSlugPart = customAlphabet(SLUG_ALPHABET, 8);

function slug(): string {
  return `ws-${randomSlugPart()}`;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

function isDuplicateOn(error: unknown, field: string): boolean {
  if (!isDuplicateKeyError(error)) return false;
  const keyPattern = (error as { keyPattern?: Record<string, unknown> }).keyPattern;
  return Boolean(keyPattern?.[field]);
}

async function createWorkspaceWithUniqueSlug(user: UserDoc): Promise<WorkspaceDoc> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await Workspace.create({
        name: `${user.name}的空间`,
        slug: slug(),
        ownerId: user._id,
        isPersonal: true,
      });
    } catch (error) {
      if (!isDuplicateOn(error, 'slug')) throw error;
    }
  }
  throw new ApiError(500, 'INTERNAL', '工作区创建失败，请稍后重试');
}

type UserDoc = IUser & { _id: { toString(): string } };
type WorkspaceDoc = IWorkspace & { _id: { toString(): string } };

async function compensate(created: {
  userId?: unknown;
  workspaceId?: unknown;
  membershipId?: unknown;
  categoryIds?: unknown[];
}) {
  const failures: string[] = [];
  const attempt = async (label: string, action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  if (created.workspaceId) {
    await attempt('templates', () =>
      PromptTemplate.deleteMany({ workspaceId: created.workspaceId }),
    );
  }
  if (created.categoryIds?.length) {
    await attempt('categories', () => Category.deleteMany({ _id: { $in: created.categoryIds } }));
  }
  if (created.membershipId) {
    await attempt('membership', () => Membership.deleteOne({ _id: created.membershipId }));
  }
  if (created.workspaceId) {
    await attempt('workspace', () => Workspace.deleteOne({ _id: created.workspaceId }));
  }
  if (created.userId) {
    await attempt('user', () => User.deleteOne({ _id: created.userId }));
  }

  if (failures.length > 0) {
    console.error(JSON.stringify({ level: 'error', message: '注册补偿失败', failures }));
  }
}

export async function registerUser(input: RegisterInput): Promise<{
  user: UserDoc;
  workspace: WorkspaceDoc;
}> {
  await connectDB();

  const passwordHash = await hashPassword(input.password);
  const created: {
    userId?: unknown;
    workspaceId?: unknown;
    membershipId?: unknown;
    categoryIds?: unknown[];
  } = {};

  try {
    const user = (await User.create({
      email: input.email,
      passwordHash,
      name: input.name,
      avatarColor: 'sage',
    })) as unknown as UserDoc;
    created.userId = user._id;

    const workspace = await createWorkspaceWithUniqueSlug(user);
    created.workspaceId = workspace._id;

    const membership = await Membership.create({
      workspaceId: workspace._id,
      userId: user._id,
      role: 'owner',
    });
    created.membershipId = membership._id;

    const categoryIds: unknown[] = [];
    const categories: Array<{ _id: Types.ObjectId; name: string }> = [];
    for (const item of DEFAULT_CATEGORIES) {
      const category = await Category.create({
        workspaceId: workspace._id,
        parentId: null,
        name: item.name,
        path: item.name,
        depth: 0,
        sortOrder: item.sortOrder,
        createdBy: user._id,
        updatedBy: user._id,
      });
      categoryIds.push(category._id);
      categories.push(category);
    }
    created.categoryIds = categoryIds;

    const defaultCategory = categories.find((item) => item.name === '我的模板') ?? categories[0];
    await Workspace.updateOne(
      { _id: workspace._id },
      { $set: { 'settings.defaultCategoryId': defaultCategory._id } },
    );

    // M4：把 6 条内置示例模板复制进新用户自己的 workspace（不跨租户共享读取）
    await installBuiltinTemplates({
      workspaceId: workspace._id as unknown as Types.ObjectId,
      userId: user._id as unknown as Types.ObjectId,
      categories: categories.map((category) => ({ id: category._id, name: category.name })),
    });

    // 返回刚写入设置后的文档（toWorkspaceDto 读取 settings）
    const fresh = (await Workspace.findById(workspace._id).lean()) as WorkspaceDoc | null;

    return { user, workspace: fresh ?? workspace };
  } catch (error) {
    await compensate(created);
    if (isDuplicateOn(error, 'email')) throw new ApiError(409, 'EMAIL_TAKEN');
    if (error instanceof ApiError) throw error;
    throw new ApiError(500, 'INTERNAL', '注册失败，请稍后重试', { cause: error });
  }
}
