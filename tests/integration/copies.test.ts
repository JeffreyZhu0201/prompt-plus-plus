import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type TestContext,
} from 'vitest';

import { POST as copiesPost } from '@/app/api/v1/prompts/[id]/copies/route';
import { POST as duplicatePost } from '@/app/api/v1/prompts/[id]/duplicate/route';
import {
  DELETE as versionDelete,
  GET as versionGet,
} from '@/app/api/v1/prompts/[id]/versions/[versionId]/route';
import { GET as versionsGet } from '@/app/api/v1/prompts/[id]/versions/route';
import { PATCH as promptPatch } from '@/app/api/v1/prompts/[id]/route';
import { resetCopyRateLimiter } from '@/lib/auth/rate-limit';
import { contentHash, normalizeForHash, sha256Hex } from '@/lib/prompt/hash';
import { CopyEvent, PromptTemplate, PromptVersion } from '@/lib/db/models';
import { createPrompt } from '@/lib/services/prompts';

import { addMember, createTenant, type TestTenant } from './fixtures';
import { mongoAvailabilityReason, startTestDatabase } from './db';

const sessionState = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; name: string; avatarColor?: string },
}));

vi.mock('@/lib/auth/session', () => ({
  getSessionUser: vi.fn(async () => sessionState.user),
}));

const BASE = 'http://localhost:3000';

type Handler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

async function call(
  handler: unknown,
  options: { method?: string; path: string; body?: unknown },
  params: Record<string, string> = {},
): Promise<Response> {
  const fn = handler as Handler;
  const request = new Request(`${BASE}${options.path}`, {
    method: options.method ?? 'GET',
    headers: options.body !== undefined ? { 'content-type': 'application/json' } : {},
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  return fn(request, { params: Promise.resolve(params) });
}

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function setAs(tenant: TestTenant | null, userId?: string) {
  if (!tenant) {
    sessionState.user = null;
    return;
  }
  sessionState.user = {
    id: userId ?? tenant.user._id.toString(),
    email: tenant.user.email,
    name: tenant.user.name,
  };
}

let db: { stop: () => Promise<void> } | null = null;
let skipReason = '';
let alpha: TestTenant;
let beta: TestTenant;
let viewer: { id: string; email: string; name: string };
let copyCounter = 0;

beforeAll(async () => {
  try {
    db = await startTestDatabase();
  } catch (error) {
    skipReason = `${mongoAvailabilityReason()}：${error instanceof Error ? error.message : String(error)}`;
    console.warn(`[copies] 集成测试跳过：${skipReason}`);
    return;
  }
  alpha = await createTenant('copy-alpha');
  beta = await createTenant('copy-beta');
  viewer = await addMember(alpha.workspace._id.toString(), 'copy-viewer@example.com', 'viewer');
});

afterAll(async () => {
  await db?.stop();
});

beforeEach(() => {
  resetCopyRateLimiter();
  if (db && alpha) setAs(alpha);
});

function needsDb(ctx: TestContext): boolean {
  if (!db) {
    ctx.skip(skipReason);
    return false;
  }
  return true;
}

async function makePrompt(
  tenant: TestTenant,
  rawTemplate = '请为 {{product}} 写一段介绍。',
  title = `测试模板 ${++copyCounter}`,
) {
  const prompt = await createPrompt(tenant.ctx, {
    workspaceId: tenant.workspace._id.toString(),
    categoryId: tenant.categories.writing._id.toString(),
    title,
    description: 'M3 复制测试',
    rawTemplate,
  });
  return prompt.id;
}

async function postCopy(
  promptId: string,
  payload: Record<string, unknown>,
  as: 'owner' | 'viewer' | 'beta' | 'none' = 'owner',
) {
  if (as === 'none') setAs(null);
  else if (as === 'beta') setAs(beta);
  else if (as === 'viewer') setAs(alpha, viewer.id);
  else setAs(alpha);
  return call(
    copiesPost,
    { method: 'POST', path: `/api/v1/prompts/${promptId}/copies`, body: payload },
    { id: promptId },
  );
}

type CopyBody = {
  deduped: boolean;
  copyCount: number;
  copyId: string;
  charCount: number;
  softLimitReached: boolean;
  replayed?: boolean;
  dedupeOfVersionNo?: number;
  version: { id: string; versionNo: number; createdAt: string | null; charCount: number };
};

describe('POST /api/v1/prompts/:id/copies（存档并复制）', () => {
  it('首次复制 201 → 新建不可变 V1、CopyEvent 与计数；rev 与 hash 不变', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha);
    const before = await PromptTemplate.findById(promptId).lean();
    const response = await postCopy(promptId, {
      rev: before!.rev,
      values: { product: 'Notion' },
      clientContentHash: 'client-says-whatever',
    });
    expect(response.status).toBe(201);
    const payload = await body<CopyBody>(response);
    expect(payload).toMatchObject({
      deduped: false,
      copyCount: 1,
      softLimitReached: false,
      charCount: 16,
    });
    expect(payload.version).toMatchObject({ versionNo: 1, charCount: 16 });
    expect(payload.version.id).toMatch(/^[0-9a-f]{24}$/);
    expect(payload.version.createdAt).toBeTruthy();

    const version = await PromptVersion.findById(payload.version.id).lean();
    expect(version).not.toBeNull();
    expect(version!.versionNo).toBe(1);
    expect(version!.compiledText).toBe('请为 Notion 写一段介绍。');
    expect(version!.contentHash).toBe(contentHash('请为 Notion 写一段介绍。'));
    expect(version!.charCount).toBe(Array.from(version!.compiledText).length);
    expect(version!.source).toBe('copy');
    expect(version!.createdBy?.toString()).toBe(alpha.user._id.toString());
    const storedValues = version!.values as unknown;
    const productValue =
      storedValues instanceof Map
        ? (storedValues as Map<string, string>).get('product')
        : (storedValues as Record<string, string>).product;
    expect(productValue).toBe('Notion');
    expect(version!.blocks.map((block) => block.type)).toEqual(['text', 'blank', 'text']);

    const events = await CopyEvent.find({ templateId: promptId }).lean();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ deduped: false, contentHash: version!.contentHash });
    expect(events[0].versionId?.toString()).toBe(payload.version.id);

    const updated = await PromptTemplate.findById(promptId).lean();
    expect(updated!.copyCount).toBe(1);
    expect(updated!.lastVersionNo).toBe(1);
    expect(updated!.versionCounter).toBe(1);
    expect(updated!.rev).toBe(before!.rev);
    expect(updated!.lastCopiedAt).toBeInstanceOf(Date);
  });

  it('相同内容连续两次 → 200 deduped、仅 1 个版本、copyCount=2', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha);
    const rev = (await PromptTemplate.findById(promptId).lean())!.rev;

    const first = await postCopy(promptId, { rev, values: { product: '咖啡' } });
    expect(first.status).toBe(201);
    const second = await postCopy(promptId, { rev, values: { product: '咖啡' } });
    expect(second.status).toBe(200);
    const payload = await body<CopyBody>(second);
    expect(payload).toMatchObject({
      deduped: true,
      copyCount: 2,
      dedupeOfVersionNo: 1,
      version: { versionNo: 1 },
    });

    expect(await PromptVersion.countDocuments({ templateId: promptId })).toBe(1);
    const events = await CopyEvent.find({ templateId: promptId }).sort({ createdAt: 1 }).lean();
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.deduped)).toEqual([false, true]);
    expect(events[1].versionId?.toString()).toBe(events[0].versionId?.toString());
    expect(events[1].contentHash).toBe(events[0].contentHash);

    const prompt = await PromptTemplate.findById(promptId).lean();
    expect(prompt!.copyCount).toBe(2);
    expect(prompt!.lastVersionNo).toBe(1);
    expect(prompt!.versionCounter).toBe(1);
  });

  it('不同内容 → 新版本 V2，versionNo 递增，列表 useCount 正确', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha);
    const rev = (await PromptTemplate.findById(promptId).lean())!.rev;

    expect((await postCopy(promptId, { rev, values: { product: '咖啡' } })).status).toBe(201);
    expect((await postCopy(promptId, { rev, values: { product: '咖啡' } })).status).toBe(200);
    const third = await postCopy(promptId, { rev, values: { product: '茶' } });
    expect(third.status).toBe(201);
    const payload = await body<CopyBody>(third);
    expect(payload).toMatchObject({ deduped: false, copyCount: 3, version: { versionNo: 2 } });

    const prompt = await PromptTemplate.findById(promptId).lean();
    expect(prompt!.lastVersionNo).toBe(2);
    expect(prompt!.versionCounter).toBe(2);

    setAs(alpha);
    const list = await call(
      versionsGet,
      { path: `/api/v1/prompts/${promptId}/versions` },
      { id: promptId },
    );
    expect(list.status).toBe(200);
    const data = await body<{
      items: Array<{ versionNo: number; useCount: number; charCount: number }>;
    }>(list);
    expect(data.items.map((item) => item.versionNo)).toEqual([2, 1]);
    expect(data.items.find((item) => item.versionNo === 1)!.useCount).toBe(2);
    expect(data.items.find((item) => item.versionNo === 2)!.useCount).toBe(1);
  });

  it('rev 不匹配 → 409 REV_CONFLICT 且不写版本/事件；PATCH 后旧 rev 仍冲突、新 rev 成功', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha);
    const stale = await postCopy(promptId, { rev: 99, values: { product: '咖啡' } });
    expect(stale.status).toBe(409);
    expect((await body(stale)).error).toMatchObject({ code: 'REV_CONFLICT' });
    expect(await PromptVersion.countDocuments({ templateId: promptId })).toBe(0);
    expect(await CopyEvent.countDocuments({ templateId: promptId })).toBe(0);

    setAs(alpha);
    const patched = await call(
      promptPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}`,
        body: { rev: 1, rawTemplate: '请为 {{product}} 写一段全新的介绍。' },
      },
      { id: promptId },
    );
    expect(patched.status).toBe(200);
    expect((await body<{ prompt: { rev: number } }>(patched)).prompt.rev).toBe(2);

    const oldRev = await postCopy(promptId, { rev: 1, values: { product: '咖啡' } });
    expect(oldRev.status).toBe(409);
    const newRev = await postCopy(promptId, { rev: 2, values: { product: '咖啡' } });
    expect(newRev.status).toBe(201);
    const version = await PromptVersion.findById((await body<CopyBody>(newRev)).version.id).lean();
    expect(version!.compiledText).toBe('请为 咖啡 写一段全新的介绍。');
  });

  it('2026-12-22：必填移除后缺失空位可存档（空串）；未知 key 仍被忽略', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha);
    const rev = (await PromptTemplate.findById(promptId).lean())!.rev;

    // 旧模板的 required=true 不再阻断：未填写输出空串并建档 V1
    const withEmpty = await postCopy(promptId, { rev, values: {} });
    expect(withEmpty.status).toBe(201);
    const emptyVersion = await PromptVersion.findById(
      (await body<CopyBody>(withEmpty)).version.id,
    ).lean();
    expect(emptyVersion!.compiledText).toBe('请为  写一段介绍。');
    const emptyValues = emptyVersion!.values as unknown;
    const emptyKeys =
      emptyValues instanceof Map
        ? Array.from(emptyValues.keys())
        : Object.keys(emptyValues as object);
    expect(emptyKeys).toEqual([]);
    expect(await CopyEvent.countDocuments({ templateId: promptId })).toBe(1);

    const ok = await postCopy(promptId, {
      rev,
      values: { product: '咖啡', unknownKey: '忽略我' },
    });
    expect(ok.status).toBe(201);
    const version = await PromptVersion.findById((await body<CopyBody>(ok)).version.id).lean();
    expect(version!.compiledText).toBe('请为 咖啡 写一段介绍。');
    const values = version!.values as unknown;
    const storedKeys =
      values instanceof Map ? Array.from(values.keys()) : Object.keys(values as object);
    expect(storedKeys).toEqual(['product']);
  });

  it('compiledText 超 65,536 字符 → 413 LIMIT_EXCEEDED', async (ctx) => {
    if (!needsDb(ctx)) return;
    const rawTemplate = `${'甲'.repeat(30_000)} {{big}}`;
    const promptId = await makePrompt(alpha, rawTemplate);
    const rev = (await PromptTemplate.findById(promptId).lean())!.rev;
    const tooLong = await postCopy(promptId, { rev, values: { big: '乙'.repeat(40_000) } });
    expect(tooLong.status).toBe(413);
    expect((await body(tooLong)).error).toMatchObject({ code: 'LIMIT_EXCEEDED' });
    expect(await PromptVersion.countDocuments({ templateId: promptId })).toBe(0);

    const atLimit = await postCopy(promptId, {
      rev,
      values: { big: '乙'.repeat(65_536 - 30_001) },
    });
    expect(atLimit.status).toBe(201);
  });

  it('clientRequestId 幂等：同模板重复提交回放首次结果，不重复计数', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha);
    const rev = (await PromptTemplate.findById(promptId).lean())!.rev;

    const first = await postCopy(promptId, {
      rev,
      values: { product: '咖啡' },
      clientRequestId: 'req-001',
    });
    expect(first.status).toBe(201);
    const firstBody = await body<CopyBody>(first);

    const replay = await postCopy(promptId, {
      rev,
      values: { product: '咖啡' },
      clientRequestId: 'req-001',
    });
    expect(replay.status).toBe(200);
    const replayBody = await body<CopyBody>(replay);
    expect(replayBody).toMatchObject({
      replayed: true,
      deduped: false,
      copyId: firstBody.copyId,
      copyCount: 1,
      version: { versionNo: 1 },
    });
    expect(await PromptVersion.countDocuments({ templateId: promptId })).toBe(1);
    expect(await CopyEvent.countDocuments({ templateId: promptId })).toBe(1);
    expect((await PromptTemplate.findById(promptId).lean())!.copyCount).toBe(1);
  });

  it('版本硬上限 500 → 新内容 413；相同内容仍可去重计数（软上限 200 提示）', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha, '固定 {{name}}');
    const prompt = await PromptTemplate.findById(promptId).lean();
    const docs = Array.from({ length: 500 }, (_, index) => ({
      workspaceId: alpha.workspace._id,
      templateId: prompt!._id,
      versionNo: index + 1,
      blocks: prompt!.blocks,
      values: new Map(index === 499 ? [['name', '同内容']] : [['name', `第${index}版`]]),
      compiledText: index === 499 ? '固定 同内容' : `固定 第${index}版`,
      contentHash: index === 499 ? contentHash('固定 同内容') : `seed-hash-${index}`,
      charCount: 4,
      source: 'copy',
      createdBy: alpha.user._id,
      deletedAt: null,
    }));
    await PromptVersion.insertMany(docs);
    await PromptTemplate.updateOne(
      { _id: prompt!._id },
      { $set: { versionCounter: 500, lastVersionNo: 500 } },
    );

    const dedup = await postCopy(promptId, { rev: prompt!.rev, values: { name: '同内容' } });
    expect(dedup.status).toBe(200);
    expect((await body<CopyBody>(dedup)).deduped).toBe(true);

    const blocked = await postCopy(promptId, { rev: prompt!.rev, values: { name: '新内容' } });
    expect(blocked.status).toBe(413);
    expect((await body(blocked)).error).toMatchObject({ code: 'LIMIT_EXCEEDED' });

    // 软上限：199 个版本时新增第 200 个 → softLimitReached=true
    const softPromptId = await makePrompt(alpha, '软 {{name}}');
    const softPrompt = await PromptTemplate.findById(softPromptId).lean();
    await PromptVersion.insertMany(
      Array.from({ length: 199 }, (_, index) => ({
        workspaceId: alpha.workspace._id,
        templateId: softPrompt!._id,
        versionNo: index + 1,
        blocks: softPrompt!.blocks,
        values: new Map([['name', `软${index}`]]),
        compiledText: `软 软${index}`,
        contentHash: `soft-seed-${index}`,
        charCount: 3,
        source: 'copy',
        createdBy: alpha.user._id,
        deletedAt: null,
      })),
    );
    await PromptTemplate.updateOne(
      { _id: softPrompt!._id },
      { $set: { versionCounter: 199, lastVersionNo: 199 } },
    );
    const soft = await postCopy(softPromptId, { rev: softPrompt!.rev, values: { name: '第二百' } });
    expect(soft.status).toBe(201);
    expect((await body<CopyBody>(soft)).softLimitReached).toBe(true);
  });

  it('权限与隔离：未登录 401、非成员 404、viewer 可复制但不可删版本', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha);
    const rev = (await PromptTemplate.findById(promptId).lean())!.rev;

    expect((await postCopy(promptId, { rev, values: { product: '咖啡' } }, 'none')).status).toBe(
      401,
    );
    expect((await postCopy(promptId, { rev, values: { product: '咖啡' } }, 'beta')).status).toBe(
      404,
    );

    const viewerCopy = await postCopy(promptId, { rev, values: { product: '咖啡' } }, 'viewer');
    expect(viewerCopy.status).toBe(201);
    const versionId = (await body<CopyBody>(viewerCopy)).version.id;

    setAs(alpha, viewer.id);
    const viewerDelete = await call(
      versionDelete,
      { method: 'DELETE', path: `/api/v1/prompts/${promptId}/versions/${versionId}` },
      { id: promptId, versionId },
    );
    expect(viewerDelete.status).toBe(403);
    expect((await body(viewerDelete)).error).toMatchObject({ code: 'FORBIDDEN' });

    setAs(alpha);
    const okDelete = await call(
      versionDelete,
      { method: 'DELETE', path: `/api/v1/prompts/${promptId}/versions/${versionId}` },
      { id: promptId, versionId },
    );
    expect(okDelete.status).toBe(204);
  });

  it('限流：20 次/分钟/用户，第 21 次 429 + Retry-After', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha);
    const rev = (await PromptTemplate.findById(promptId).lean())!.rev;
    for (let index = 0; index < 20; index += 1) {
      const response = await postCopy(promptId, { rev, values: { product: '咖啡' } });
      expect([200, 201]).toContain(response.status);
    }
    const blocked = await postCopy(promptId, { rev, values: { product: '咖啡' } });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await body(blocked)).error).toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('GET/DELETE /api/v1/prompts/:id/versions/:versionId（只读快照与软删除）', () => {
  it('详情返回 blocks/values/compiledText/hash；跨租户、错模板、已删除 → 404', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha);
    const otherPromptId = await makePrompt(alpha);
    const rev = (await PromptTemplate.findById(promptId).lean())!.rev;
    const created = await body<CopyBody>(
      await postCopy(promptId, { rev, values: { product: '咖啡' } }),
    );
    const versionId = created.version.id;

    setAs(alpha);
    const detail = await call(
      versionGet,
      { path: `/api/v1/prompts/${promptId}/versions/${versionId}` },
      { id: promptId, versionId },
    );
    expect(detail.status).toBe(200);
    const version = (await body<{ version: Record<string, unknown> }>(detail)).version;
    expect(version).toMatchObject({
      id: versionId,
      templateId: promptId,
      versionNo: 1,
      compiledText: '请为 咖啡 写一段介绍。',
      contentHash: contentHash('请为 咖啡 写一段介绍。'),
      charCount: 12,
      useCount: 1,
      source: 'copy',
      values: { product: '咖啡' },
    });
    expect(Array.isArray(version.blocks)).toBe(true);
    expect((version.blocks as Array<{ type: string }>).map((b) => b.type)).toEqual([
      'text',
      'blank',
      'text',
    ]);

    // 错模板 / 跨租户 / 非法 id → 404
    const wrongTemplate = await call(
      versionGet,
      { path: `/api/v1/prompts/${otherPromptId}/versions/${versionId}` },
      { id: otherPromptId, versionId },
    );
    expect(wrongTemplate.status).toBe(404);
    const badId = await call(
      versionGet,
      { path: `/api/v1/prompts/${promptId}/versions/not-an-id` },
      { id: promptId, versionId: 'not-an-id' },
    );
    expect(badId.status).toBe(404);

    setAs(beta);
    const hidden = await call(
      versionGet,
      { path: `/api/v1/prompts/${promptId}/versions/${versionId}` },
      { id: promptId, versionId },
    );
    expect(hidden.status).toBe(404);
    setAs(null);
    const unauth = await call(
      versionGet,
      { path: `/api/v1/prompts/${promptId}/versions/${versionId}` },
      { id: promptId, versionId },
    );
    expect(unauth.status).toBe(401);

    // 删除后详情/列表 404，版本编号不复用
    setAs(alpha);
    const deleted = await call(
      versionDelete,
      { method: 'DELETE', path: `/api/v1/prompts/${promptId}/versions/${versionId}` },
      { id: promptId, versionId },
    );
    expect(deleted.status).toBe(204);
    const again = await call(
      versionDelete,
      { method: 'DELETE', path: `/api/v1/prompts/${promptId}/versions/${versionId}` },
      { id: promptId, versionId },
    );
    expect(again.status).toBe(404);
    const gone = await call(
      versionGet,
      { path: `/api/v1/prompts/${promptId}/versions/${versionId}` },
      { id: promptId, versionId },
    );
    expect(gone.status).toBe(404);

    const list = await body<{ items: unknown[] }>(
      await call(versionsGet, { path: `/api/v1/prompts/${promptId}/versions` }, { id: promptId }),
    );
    expect(list.items).toHaveLength(0);

    const next = await postCopy(promptId, { rev, values: { product: '茶' } });
    expect(next.status).toBe(201);
    expect((await body<CopyBody>(next)).version.versionNo).toBe(2);
  });
});

describe('POST /api/v1/prompts/:id/duplicate（409 冲突「另存副本」）', () => {
  it('复制模板与正文覆盖：新 prompt rev=1，分类计数 +1；viewer 403', async (ctx) => {
    if (!needsDb(ctx)) return;
    const promptId = await makePrompt(alpha, '原始 {{name}}');
    const beforeCount = (await PromptTemplate.countDocuments({
      workspaceId: alpha.workspace._id,
    }))!;

    setAs(alpha);
    const duplicated = await call(
      duplicatePost,
      {
        method: 'POST',
        path: `/api/v1/prompts/${promptId}/duplicate`,
        body: { rawTemplate: '本地草稿 {{name}}' },
      },
      { id: promptId },
    );
    expect(duplicated.status).toBe(201);
    const created = (await body<{ prompt: Record<string, unknown> }>(duplicated)).prompt;
    expect(created.id).not.toBe(promptId);
    expect(String(created.title)).toMatch(/副本$/);
    expect(created.rev).toBe(1);
    expect(created.rawTemplate).toBe('本地草稿 {{name}}');
    expect(created.copyCount).toBe(0);
    expect(created.lastVersionNo).toBe(0);
    expect(await PromptTemplate.countDocuments({ workspaceId: alpha.workspace._id })).toBe(
      beforeCount + 1,
    );

    const original = await PromptTemplate.findById(promptId).lean();
    expect(original!.rawTemplate).toBe('原始 {{name}}');

    const withBlocks = await call(
      duplicatePost,
      {
        method: 'POST',
        path: `/api/v1/prompts/${promptId}/duplicate`,
        body: {
          title: '自定义标题',
          blocks: [
            { id: 't1', type: 'text', text: '块覆盖 ' },
            { id: 'b1', type: 'blank', key: 'name', label: '名字', input: 'short', required: true },
          ],
        },
      },
      { id: promptId },
    );
    expect(withBlocks.status).toBe(201);
    const blockPrompt = (await body<{ prompt: { title: string; rawTemplate: string } }>(withBlocks))
      .prompt;
    expect(blockPrompt.title).toBe('自定义标题');
    expect(blockPrompt.rawTemplate).toBe('块覆盖 {{name}}');

    setAs(alpha, viewer.id);
    const forbidden = await call(
      duplicatePost,
      { method: 'POST', path: `/api/v1/prompts/${promptId}/duplicate`, body: {} },
      { id: promptId },
    );
    expect(forbidden.status).toBe(403);

    setAs(beta);
    const hidden = await call(
      duplicatePost,
      { method: 'POST', path: `/api/v1/prompts/${promptId}/duplicate`, body: {} },
      { id: promptId },
    );
    expect(hidden.status).toBe(404);
  });
});

describe('content hash（PLAN §3.5.3）', () => {
  it('sha256 向量、CRLF→LF 与首尾 trim', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(normalizeForHash('  a\r\nb  ')).toBe('a\nb');
    expect(contentHash('  a\r\nb  ')).toBe(contentHash('a\nb'));
    expect(contentHash('Ａ')).not.toBe(contentHash('A')); // 不做 Unicode 归一化
    expect(sha256Hex('中文🎉')).toHaveLength(64);
  });
});
