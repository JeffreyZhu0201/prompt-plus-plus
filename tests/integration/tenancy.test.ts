import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest';

import { ApiError } from '@/lib/api/error';
import { findCategoryForMember, patchCategory } from '@/lib/services/categories';
import { compilePromptById, deletePrompt, getPrompt, patchPrompt } from '@/lib/services/prompts';
import { getVersionForMember } from '@/lib/services/versions';

import { createTenant, type TestTenant } from './fixtures';
import { mongoAvailabilityReason, startTestDatabase } from './db';

let db: { stop: () => Promise<void> } | null = null;
let skipReason = '';

let alpha: TestTenant;
let beta: TestTenant;

beforeAll(async () => {
  try {
    db = await startTestDatabase();
  } catch (error) {
    skipReason = `${mongoAvailabilityReason()}：${error instanceof Error ? error.message : String(error)}`;
    console.warn(`[tenancy] 集成测试跳过：${skipReason}`);
    return;
  }
  alpha = await createTenant('alpha');
  beta = await createTenant('beta');
});

afterAll(async () => {
  await db?.stop();
});

function needsDb(ctx: TestContext): boolean {
  if (!db) {
    ctx.skip(skipReason);
    return false;
  }
  return true;
}

async function expect404(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
    throw new Error('预期抛出 404，但调用成功了');
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  }
}

/**
 * PLAN §9.4 隔离规则：跨租户读写一律 404（不泄露资源是否存在）。
 * 7 个用例覆盖分类读/写、模板读/写/删、版本读、编译。
 */
describe('跨租户隔离（7 用例）', () => {
  it('读取他人分类 → 404', (ctx) => {
    if (!needsDb(ctx)) return;
    return expect404(findCategoryForMember(beta.ctx, alpha.categories.writing._id.toString()));
  });

  it('写入他人分类 → 404', (ctx) => {
    if (!needsDb(ctx)) return;
    return expect404(
      patchCategory(beta.ctx, alpha.categories.writing._id.toString(), { name: '越权改名' }),
    );
  });

  it('读取他人模板 → 404', (ctx) => {
    if (!needsDb(ctx)) return;
    return expect404(getPrompt(beta.ctx, alpha.prompt._id.toString()));
  });

  it('写入他人模板 → 404', (ctx) => {
    if (!needsDb(ctx)) return;
    return expect404(patchPrompt(beta.ctx, alpha.prompt._id.toString(), { rev: 1, title: '越权' }));
  });

  it('删除他人模板 → 404', (ctx) => {
    if (!needsDb(ctx)) return;
    return expect404(deletePrompt(beta.ctx, alpha.prompt._id.toString()));
  });

  it('读取他人版本 → 404', (ctx) => {
    if (!needsDb(ctx)) return;
    return expect404(
      getVersionForMember(beta.ctx, alpha.prompt._id.toString(), alpha.version._id.toString()),
    );
  });

  it('编译他人模板 → 404', (ctx) => {
    if (!needsDb(ctx)) return;
    return expect404(compilePromptById(beta.ctx, alpha.prompt._id.toString(), { topic: 'x' }));
  });

  it('同租户读取正常（对照组）', (ctx) => {
    if (!needsDb(ctx)) return;
    return expect(getPrompt(alpha.ctx, alpha.prompt._id.toString())).resolves.toMatchObject({
      id: alpha.prompt._id.toString(),
      title: alpha.prompt.title,
    });
  });
});
