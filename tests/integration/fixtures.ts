import { nanoid } from 'nanoid';

import { hashPassword } from '@/lib/auth/password';
import {
  Category,
  Membership,
  PromptTemplate,
  PromptVersion,
  User,
  Workspace,
} from '@/lib/db/models';
import type { TenantContext } from '@/lib/auth/guards';
import { parse, render, toBlocks } from '@/lib/prompt/blocks';

export const TEST_PASSWORD = 'fixtures-only-password-2026';

export type TestTenant = {
  user: { _id: { toString(): string }; name: string; email: string; avatarColor: string };
  workspace: { _id: { toString(): string }; name: string; slug: string };
  categories: {
    myTemplates: { _id: { toString(): string }; name: string };
    writing: { _id: { toString(): string }; name: string };
    work: { _id: { toString(): string }; name: string };
  };
  prompt: { _id: { toString(): string }; title: string };
  version: { _id: { toString(): string }; versionNo: number };
  ctx: TenantContext;
};

/** 建一个完整的租户：用户 + 工作区 + owner + 3 分类 + 1 模板 + 1 版本。 */
export async function createTenant(label: string): Promise<TestTenant> {
  const passwordHash = await hashPassword(TEST_PASSWORD);
  const user = await User.create({
    email: `${label}@example.com`,
    passwordHash,
    name: label,
    avatarColor: 'sage',
  });

  const workspace = await Workspace.create({
    name: `${label} 的空间`,
    slug: `ws-${label}`,
    ownerId: user._id,
    isPersonal: true,
  });

  await Membership.create({ workspaceId: workspace._id, userId: user._id, role: 'owner' });

  const specs = [
    { name: '我的模板', sortOrder: 100 },
    { name: '写作', sortOrder: 200 },
    { name: '工作', sortOrder: 300 },
  ];
  const categories = [] as Array<{ _id: { toString(): string }; name: string }>;
  for (const spec of specs) {
    categories.push(
      await Category.create({
        workspaceId: workspace._id,
        parentId: null,
        name: spec.name,
        path: spec.name,
        depth: 0,
        sortOrder: spec.sortOrder,
        createdBy: user._id,
        updatedBy: user._id,
      }),
    );
  }

  const [myTemplates, writing, work] = categories;
  await Workspace.updateOne(
    { _id: workspace._id },
    { $set: { 'settings.defaultCategoryId': myTemplates._id } },
  );

  const content = parse('为 {{topic}} 写一段介绍。');
  const blocks = toBlocks(content, () => nanoid(12));
  const prompt = await PromptTemplate.create({
    workspaceId: workspace._id,
    categoryId: writing._id,
    title: '商品介绍',
    description: '测试模板',
    tags: ['测试'],
    blocks,
    rawTemplate: render(content),
    rev: 1,
    createdBy: user._id,
    updatedBy: user._id,
  });

  const version = await PromptVersion.create({
    workspaceId: workspace._id,
    templateId: prompt._id,
    versionNo: 1,
    values: { topic: '示例商品' },
    compiledText: '为 示例商品 写一段介绍。',
    contentHash: `hash-${label}-1`,
    charCount: 14,
    createdBy: user._id,
    source: 'copy',
  });

  const ctx: TenantContext = {
    user: {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      avatarColor: user.avatarColor,
    },
    userId: user._id.toString(),
    workspaceId: workspace._id.toString(),
    role: 'owner',
  };

  return { user, workspace, categories: { myTemplates, writing, work }, prompt, version, ctx };
}

/** 给某个用户在工作区里加成员（默认 viewer），用于 403 测试。 */
export async function addMember(
  workspaceId: string,
  email: string,
  role: 'editor' | 'viewer',
): Promise<{ id: string; email: string; name: string }> {
  const user = await User.create({
    email,
    passwordHash: await hashPassword(TEST_PASSWORD),
    name: email.split('@')[0],
  });
  await Membership.create({ workspaceId, userId: user._id, role });
  return { id: user._id.toString(), email: user.email, name: user.name };
}
