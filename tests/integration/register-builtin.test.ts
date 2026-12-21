import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { TenantContext } from '@/lib/auth/guards';
import { registerUser } from '@/lib/auth/register';
import { Category, Membership, PromptTemplate, PromptVersion, User } from '@/lib/db/models';
import { getPrompt } from '@/lib/services/prompts';
import { SEED_TEMPLATES } from '@/lib/seed/templates';

import { mongoAvailabilityReason, startTestDatabase } from './db';

let db: { stop: () => Promise<void> } | null = null;
let skipReason = '';

beforeAll(async () => {
  try {
    db = await startTestDatabase();
  } catch (error) {
    skipReason = `${mongoAvailabilityReason()}：${error instanceof Error ? error.message : String(error)}`;
    console.warn(`[register-builtin] 集成测试跳过：${skipReason}`);
  }
});

afterAll(async () => {
  await db?.stop();
});

function ctxFor(
  user: { _id: { toString(): string }; email: string; name: string },
  workspaceId: string,
): TenantContext {
  return {
    user: {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      avatarColor: 'sage',
    },
    userId: user._id.toString(),
    workspaceId,
    role: 'owner',
  };
}

describe('注册时复制 6 条内置模板（租户隔离）', () => {
  it('新用户在自己的 workspace 内直接获得 6 条可用模板与正确分类计数', async (testCtx) => {
    if (!db) return testCtx.skip(skipReason);
    const email = `builtin-${Date.now()}@example.com`;
    const { user, workspace } = await registerUser({
      email,
      password: 'vitest-password-1234',
      name: '种子验收',
    });
    const workspaceId = workspace._id.toString();

    const membership = await Membership.findOne({ workspaceId, userId: user._id }).lean();
    expect(membership?.role).toBe('owner');

    const categories = await Category.find({ workspaceId, deletedAt: null }).lean();
    expect(categories.map((item) => item.name).sort()).toEqual(['写作', '工作', '我的模板']);
    const byName = new Map(categories.map((item) => [item.name, item]));
    expect(workspace.settings.defaultCategoryId?.toString()).toBe(
      byName.get('我的模板')?._id.toString(),
    );

    const templates = await PromptTemplate.find({ workspaceId, deletedAt: null }).lean();
    expect(templates).toHaveLength(6);
    expect(templates.map((item) => item.title).sort()).toEqual(
      SEED_TEMPLATES.map((item) => item.title).sort(),
    );
    for (const template of templates) {
      expect(template.workspaceId.toString()).toBe(workspaceId);
      expect(template.createdBy?.toString()).toBe(user._id.toString());
      expect(template.blocks.some((block) => block.type === 'blank')).toBe(true);
      expect(template.blocks.some((block) => block.type === 'text')).toBe(true);
      expect(template.rawTemplate.length).toBeGreaterThan(0);
    }

    const expectedCounts: Record<string, number> = { 我的模板: 1, 写作: 2, 工作: 3 };
    for (const [name, count] of Object.entries(expectedCounts)) {
      const doc = await Category.findById(byName.get(name)!._id).lean();
      expect(doc?.templateCount).toBe(count);
    }

    // 新用户能像自己的模板一样读取、复制（不写入版本）
    const first = templates.find((item) => item.title === '周报生成')!;
    const tenant = ctxFor(user, workspaceId);
    const detail = await getPrompt(tenant, first._id.toString());
    expect(detail.title).toBe('周报生成');
    expect(detail.blocks.some((block) => block.type === 'blank')).toBe(true);
    expect(await PromptVersion.countDocuments({ templateId: first._id })).toBe(0);
  });

  it('重复注册失败不产生重复模板；另一个租户访问这些模板 → 404', async (testCtx) => {
    if (!db) return testCtx.skip(skipReason);
    const email = `builtin-dup-${Date.now()}@example.com`;
    const first = await registerUser({
      email,
      password: 'vitest-password-1234',
      name: '租户甲',
    });
    const firstWorkspaceId = first.workspace._id.toString();

    await expect(
      registerUser({ email, password: 'vitest-password-1234', name: '重复注册' }),
    ).rejects.toMatchObject({ status: 409, code: 'EMAIL_TAKEN' });

    expect(
      await PromptTemplate.countDocuments({ workspaceId: firstWorkspaceId, deletedAt: null }),
    ).toBe(6);
    const template = await PromptTemplate.findOne({
      workspaceId: firstWorkspaceId,
      title: '面试题',
    }).lean();
    expect(template).toBeTruthy();

    const second = await registerUser({
      email: `builtin-other-${Date.now()}@example.com`,
      password: 'vitest-password-1234',
      name: '租户乙',
    });
    const otherCtx = ctxFor(second.user, second.workspace._id.toString());
    await expect(getPrompt(otherCtx, template!._id.toString())).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });

    // 两个用户各自拥有独立的 6 份副本（不是共享全局模板）
    expect(
      await PromptTemplate.countDocuments({
        workspaceId: second.workspace._id.toString(),
        deletedAt: null,
      }),
    ).toBe(6);
    const users = await User.countDocuments({ email: { $in: [email, second.user.email] } });
    expect(users).toBe(2);
  });
});
