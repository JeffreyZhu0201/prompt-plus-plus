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

import { GET as categoriesGet } from '@/app/api/v1/categories/route';
import { POST as categoryReorderPost } from '@/app/api/v1/categories/reorder/route';
import { POST as promptReorderPost } from '@/app/api/v1/prompts/reorder/route';
import { GET as promptsGet } from '@/app/api/v1/prompts/route';
import { POST as copiesPost } from '@/app/api/v1/prompts/[id]/copies/route';
import {
  DELETE as versionDelete,
  GET as versionGet,
  PATCH as versionPatch,
} from '@/app/api/v1/prompts/[id]/versions/[versionId]/route';
import { PromptTemplate, PromptVersion } from '@/lib/db/models';
import { createPrompt, listPrompts } from '@/lib/services/prompts';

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
let editor: { id: string; email: string; name: string };

type ReorderBody = { items: Array<{ id: string; sortOrder: number }> };
type VersionDto = {
  id: string;
  versionNo: number;
  rev: number;
  blocks: Array<Record<string, unknown>>;
  values: Record<string, string>;
  compiledText: string;
  contentHash: string;
  charCount: number;
  updatedAt: string | null;
  createdAt: string | null;
  useCount: number;
};

beforeAll(async () => {
  try {
    db = await startTestDatabase();
  } catch (error) {
    skipReason = `${mongoAvailabilityReason()}：${error instanceof Error ? error.message : String(error)}`;
    console.warn(`[reorder-versions] 集成测试跳过：${skipReason}`);
    return;
  }
  alpha = await createTenant('reorder-alpha');
  beta = await createTenant('reorder-beta');
  viewer = await addMember(alpha.workspace._id.toString(), 'reorder-viewer@example.com', 'viewer');
  editor = await addMember(alpha.workspace._id.toString(), 'reorder-editor@example.com', 'editor');
  setAs(alpha);
}, 240_000);

afterAll(async () => {
  await db?.stop();
});

beforeEach(() => {
  setAs(alpha);
});

async function makePrompt(tenant: TestTenant, title: string, raw: string): Promise<string> {
  const created = await createPrompt(tenant.ctx, {
    workspaceId: tenant.workspace._id.toString(),
    categoryId: tenant.categories.writing._id.toString(),
    title,
    rawTemplate: raw,
  });
  return created.id;
}

describe('POST /api/v1/categories/reorder（同父级分类批量重排）', () => {
  it('同父级全量有序重排持久化 sortOrder，并与分类树顺序一致', async (ctx: TestContext) => {
    if (skipReason) return ctx.skip(skipReason);
    setAs(alpha);
    const workspaceId = alpha.workspace._id.toString();
    const ids = [
      alpha.categories.work._id.toString(),
      alpha.categories.myTemplates._id.toString(),
      alpha.categories.writing._id.toString(),
    ];
    const res = await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: { workspaceId, parentId: null, orderedIds: ids },
    });
    expect(res.status).toBe(200);
    const payload = await body<ReorderBody>(res);
    expect(payload.items).toEqual([
      { id: ids[0], sortOrder: 100 },
      { id: ids[1], sortOrder: 200 },
      { id: ids[2], sortOrder: 300 },
    ]);

    const treeRes = await call(categoriesGet, {
      path: `/api/v1/categories?workspaceId=${workspaceId}`,
    });
    const tree = (await body<{ tree: Array<{ id: string; sortOrder: number }> }>(treeRes)).tree;
    expect(tree.map((node) => node.id)).toEqual(ids);
    expect(tree.map((node) => node.sortOrder)).toEqual([100, 200, 300]);

    // 还原顺序，避免影响后续用例的默认顺序断言
    await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: {
        workspaceId,
        parentId: null,
        orderedIds: [
          alpha.categories.myTemplates._id.toString(),
          alpha.categories.writing._id.toString(),
          alpha.categories.work._id.toString(),
        ],
      },
    });
  });

  it('校验：重复/缺失/跨租户 id → 400，跨租户父级/工作区 → 404，viewer 403，未登录 401，editor 200', async (ctx: TestContext) => {
    if (skipReason) return ctx.skip(skipReason);
    const workspaceId = alpha.workspace._id.toString();
    const work = alpha.categories.work._id.toString();
    const my = alpha.categories.myTemplates._id.toString();
    const writing = alpha.categories.writing._id.toString();

    setAs(alpha);
    const duplicate = await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: { workspaceId, parentId: null, orderedIds: [work, work, my] },
    });
    expect(duplicate.status).toBe(400);
    expect((await body<{ error: { code: string } }>(duplicate)).error.code).toBe(
      'VALIDATION_FAILED',
    );

    const partial = await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: { workspaceId, parentId: null, orderedIds: [work, my] },
    });
    expect(partial.status).toBe(400);

    const foreignId = await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: {
        workspaceId,
        parentId: null,
        orderedIds: [work, my, beta.categories.writing._id.toString()],
      },
    });
    expect(foreignId.status).toBe(400);

    const foreignParent = await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: {
        workspaceId,
        parentId: beta.categories.writing._id.toString(),
        orderedIds: [work],
      },
    });
    expect(foreignParent.status).toBe(404);

    const foreignWorkspace = await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: { workspaceId: beta.workspace._id.toString(), orderedIds: [work] },
    });
    expect(foreignWorkspace.status).toBe(404);

    setAs(alpha, viewer.id);
    const forbidden = await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: { workspaceId, parentId: null, orderedIds: [writing, my, work] },
    });
    expect(forbidden.status).toBe(403);

    setAs(null);
    const unauth = await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: { workspaceId, parentId: null, orderedIds: [writing, my, work] },
    });
    expect(unauth.status).toBe(401);

    setAs(alpha, editor.id);
    const editorOk = await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: { workspaceId, parentId: null, orderedIds: [writing, my, work] },
    });
    expect(editorOk.status).toBe(200);

    // 还原
    setAs(alpha);
    await call(categoryReorderPost, {
      method: 'POST',
      path: '/api/v1/categories/reorder',
      body: { workspaceId, parentId: null, orderedIds: [my, writing, work] },
    });
  });
});

describe('模板 sortOrder / sort=manual / POST /api/v1/prompts/reorder', () => {
  it('手动排序模式按 sortOrder 升序；批量重排持久化且不改变 rev/updatedAt；新模板追加到末尾', async (ctx: TestContext) => {
    if (skipReason) return ctx.skip(skipReason);
    setAs(alpha);
    const workspaceId = alpha.workspace._id.toString();
    const categoryId = alpha.categories.writing._id.toString();
    const p1 = alpha.prompt._id.toString();
    const p2 = await makePrompt(alpha, '手动排序二', '二 {{x}}');
    const p3 = await makePrompt(alpha, '手动排序三', '三 {{x}}');

    const initial = await listPrompts(alpha.ctx, {
      workspaceId,
      categoryId,
      includeChildren: false,
      sort: 'manual',
      order: 'asc',
      limit: 10,
    });
    expect(initial.items.map((item) => item.id)).toEqual([p1, p2, p3]);
    expect(initial.items.map((item) => item.sortOrder)).toEqual([0, 100, 200]);

    const before = await PromptTemplate.findById(p1).lean();
    const res = await call(promptReorderPost, {
      method: 'POST',
      path: '/api/v1/prompts/reorder',
      body: { workspaceId, categoryId, orderedIds: [p3, p1, p2] },
    });
    expect(res.status).toBe(200);
    expect((await body<ReorderBody>(res)).items).toEqual([
      { id: p3, sortOrder: 100 },
      { id: p1, sortOrder: 200 },
      { id: p2, sortOrder: 300 },
    ]);

    const after = await listPrompts(alpha.ctx, {
      workspaceId,
      categoryId,
      includeChildren: false,
      sort: 'manual',
      order: 'asc',
      limit: 10,
    });
    expect(after.items.map((item) => item.id)).toEqual([p3, p1, p2]);
    expect(after.items.map((item) => item.sortOrder)).toEqual([100, 200, 300]);

    const afterDoc = await PromptTemplate.findById(p1).lean();
    expect(afterDoc!.rev).toBe(before!.rev);
    expect(afterDoc!.updatedAt.toISOString()).toBe(before!.updatedAt.toISOString());

    // 游标分页在 manual 下同样可用
    const page1 = await listPrompts(alpha.ctx, {
      workspaceId,
      categoryId,
      includeChildren: false,
      sort: 'manual',
      order: 'asc',
      limit: 1,
    });
    expect(page1.items.map((item) => item.id)).toEqual([p3]);
    expect(page1.nextCursor).toBeTruthy();
    const page2 = await listPrompts(alpha.ctx, {
      workspaceId,
      categoryId,
      includeChildren: false,
      sort: 'manual',
      order: 'asc',
      limit: 1,
      cursor: page1.nextCursor ?? undefined,
    });
    expect(page2.items.map((item) => item.id)).toEqual([p1]);

    // HTTP 查询参数 sort=manual 与默认 sort=updatedAt 共存
    const httpManual = await call(promptsGet, {
      path: `/api/v1/prompts?workspaceId=${workspaceId}&categoryId=${categoryId}&includeChildren=false&sort=manual&order=asc`,
    });
    expect(httpManual.status).toBe(200);
    const manualBody = await body<{ items: Array<{ id: string }> }>(httpManual);
    expect(manualBody.items.map((item) => item.id)).toEqual([p3, p1, p2]);

    const newPrompt = await makePrompt(alpha, '追加到最后', '四 {{x}}');
    const afterAppend = await listPrompts(alpha.ctx, {
      workspaceId,
      categoryId,
      includeChildren: false,
      sort: 'manual',
      order: 'asc',
      limit: 10,
    });
    expect(afterAppend.items.map((item) => item.id)).toEqual([p3, p1, p2, newPrompt]);
    expect(afterAppend.items.find((item) => item.id === newPrompt)?.sortOrder).toBe(400);
  });

  it('校验：重复/缺失/跨租户 → 400/404，viewer 403，editor 200', async (ctx: TestContext) => {
    if (skipReason) return ctx.skip(skipReason);
    setAs(alpha);
    const workspaceId = alpha.workspace._id.toString();
    const categoryId = alpha.categories.writing._id.toString();
    const ids = (
      await listPrompts(alpha.ctx, {
        workspaceId,
        categoryId,
        includeChildren: false,
        sort: 'manual',
        order: 'asc',
        limit: 10,
      })
    ).items.map((item) => item.id);

    const duplicate = await call(promptReorderPost, {
      method: 'POST',
      path: '/api/v1/prompts/reorder',
      body: { workspaceId, categoryId, orderedIds: [ids[0], ids[0]] },
    });
    expect(duplicate.status).toBe(400);
    expect((await body<{ error: { code: string } }>(duplicate)).error.code).toBe(
      'VALIDATION_FAILED',
    );

    const partial = await call(promptReorderPost, {
      method: 'POST',
      path: '/api/v1/prompts/reorder',
      body: { workspaceId, categoryId, orderedIds: [ids[0]] },
    });
    expect(partial.status).toBe(400);

    const foreignCategory = await call(promptReorderPost, {
      method: 'POST',
      path: '/api/v1/prompts/reorder',
      body: {
        workspaceId,
        categoryId: beta.categories.writing._id.toString(),
        orderedIds: ids,
      },
    });
    expect(foreignCategory.status).toBe(404);

    setAs(alpha, viewer.id);
    const forbidden = await call(promptReorderPost, {
      method: 'POST',
      path: '/api/v1/prompts/reorder',
      body: { workspaceId, categoryId, orderedIds: [...ids].reverse() },
    });
    expect(forbidden.status).toBe(403);

    setAs(alpha, editor.id);
    const editorOk = await call(promptReorderPost, {
      method: 'POST',
      path: '/api/v1/prompts/reorder',
      body: { workspaceId, categoryId, orderedIds: [...ids].reverse() },
    });
    expect(editorOk.status).toBe(200);

    setAs(beta);
    const foreignTenant = await call(promptReorderPost, {
      method: 'POST',
      path: '/api/v1/prompts/reorder',
      body: { workspaceId, categoryId, orderedIds: ids },
    });
    expect(foreignTenant.status).toBe(404);
  });
});

describe('PATCH /api/v1/prompts/:id/versions/:versionId（编辑并保存历史快照）', () => {
  async function createCopiedVersion(
    tenant: TestTenant,
    raw: string,
    values: Record<string, string>,
  ): Promise<{ promptId: string; version: VersionDto }> {
    const promptId = await makePrompt(
      tenant,
      `快照 ${Math.random().toString(36).slice(2, 8)}`,
      raw,
    );
    const copy = await call(
      copiesPost,
      {
        method: 'POST',
        path: `/api/v1/prompts/${promptId}/copies`,
        body: { rev: 1, values },
      },
      { id: promptId },
    );
    expect(copy.status).toBe(201);
    const copyBody = await body<{ version: { id: string } }>(copy);
    const detail = await call(
      versionGet,
      { path: `/api/v1/prompts/${promptId}/versions/${copyBody.version.id}` },
      { id: promptId, versionId: copyBody.version.id },
    );
    expect(detail.status).toBe(200);
    return {
      promptId,
      version: (await body<{ version: VersionDto }>(detail)).version,
    };
  }

  it('重算 compiledText/contentHash/charCount，只改快照；模板 rev/blocks/版本数不变；旧 rev 409', async (ctx: TestContext) => {
    if (skipReason) return ctx.skip(skipReason);
    setAs(alpha);
    const { promptId, version } = await createCopiedVersion(alpha, '你好 {{name}}', { name: '甲' });
    expect(version.rev).toBe(1);
    expect(version.compiledText).toBe('你好 甲');

    const templateBefore = await PromptTemplate.findById(promptId).lean();
    const patch = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: {
          rev: 1,
          blocks: [
            { id: 't1', type: 'text', text: '更新 ' },
            { id: 'b1', type: 'blank', key: 'name', label: '名字', input: 'short' },
          ],
          values: { name: '乙', orphan: '忽略我' },
        },
      },
      { id: promptId, versionId: version.id },
    );
    expect(patch.status).toBe(200);
    const saved = (await body<{ version: VersionDto }>(patch)).version;
    expect(saved.rev).toBe(2);
    expect(saved.versionNo).toBe(version.versionNo);
    expect(saved.compiledText).toBe('更新 乙');
    expect(saved.charCount).toBe(Array.from('更新 乙').length);
    expect(saved.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(saved.values).toEqual({ name: '乙' });
    expect(saved.blocks[0]).toMatchObject({ id: 't1', type: 'text', text: '更新 ' });
    expect(saved.updatedAt).toBeTruthy();

    const templateAfter = await PromptTemplate.findById(promptId).lean();
    expect(templateAfter!.rev).toBe(templateBefore!.rev);
    expect(templateAfter!.rawTemplate).toBe(templateBefore!.rawTemplate);
    expect(templateAfter!.lastVersionNo).toBe(templateBefore!.lastVersionNo);
    expect(templateAfter!.copyCount).toBe(templateBefore!.copyCount);
    expect(templateAfter!.updatedAt.toISOString()).toBe(templateBefore!.updatedAt.toISOString());
    expect(await PromptVersion.countDocuments({ templateId: promptId })).toBe(1);

    // GET 返回更新后的快照
    const fetched = await call(
      versionGet,
      { path: `/api/v1/prompts/${promptId}/versions/${version.id}` },
      { id: promptId, versionId: version.id },
    );
    expect((await body<{ version: VersionDto }>(fetched)).version).toMatchObject({
      rev: 2,
      compiledText: '更新 乙',
      contentHash: saved.contentHash,
    });

    // 旧 rev 冲突
    const stale = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: { rev: 1, blocks: [{ id: 't1', type: 'text', text: '不应写入' }], values: {} },
      },
      { id: promptId, versionId: version.id },
    );
    expect(stale.status).toBe(409);
    expect((await body<{ error: { code: string } }>(stale)).error.code).toBe('REV_CONFLICT');
    const unchanged = await PromptVersion.findById(version.id).lean();
    expect(unchanged!.compiledText).toBe('更新 乙');
    expect(unchanged!.rev).toBe(2);
  });

  it('校验与权限：缺 rev/非法 block → 400，编译超长 → 413，viewer 403，跨租户/已删除/不存在 → 404', async (ctx: TestContext) => {
    if (skipReason) return ctx.skip(skipReason);
    setAs(alpha);
    const { promptId, version } = await createCopiedVersion(alpha, '校验 {{name}}', { name: '甲' });
    const blocks = [
      { id: 't1', type: 'text', text: '校验 ' },
      { id: 'b1', type: 'blank', key: 'name', label: '名字', input: 'short' },
    ];

    const missingRev = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: { blocks },
      },
      { id: promptId, versionId: version.id },
    );
    expect(missingRev.status).toBe(400);

    const badBlock = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: { rev: 1, blocks: [{ type: 'blank', key: '1bad', label: '坏', input: 'short' }] },
      },
      { id: promptId, versionId: version.id },
    );
    expect(badBlock.status).toBe(400);

    const tooLong = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: { rev: 1, blocks: [{ id: 't1', type: 'text', text: 'x'.repeat(65537) }], values: {} },
      },
      { id: promptId, versionId: version.id },
    );
    expect(tooLong.status).toBe(413);
    expect((await body<{ error: { code: string } }>(tooLong)).error.code).toBe('LIMIT_EXCEEDED');

    setAs(alpha, viewer.id);
    const forbidden = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: { rev: 1, blocks, values: { name: '甲' } },
      },
      { id: promptId, versionId: version.id },
    );
    expect(forbidden.status).toBe(403);

    setAs(alpha, editor.id);
    const editorOk = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: { rev: 1, blocks, values: { name: '编辑者改' } },
      },
      { id: promptId, versionId: version.id },
    );
    expect(editorOk.status).toBe(200);

    setAs(beta);
    const foreignTenant = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: { rev: 2, blocks, values: { name: '跨租户' } },
      },
      { id: promptId, versionId: version.id },
    );
    expect(foreignTenant.status).toBe(404);

    setAs(null);
    const unauth = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: { rev: 2, blocks, values: { name: '未登录' } },
      },
      { id: promptId, versionId: version.id },
    );
    expect(unauth.status).toBe(401);

    const ghost = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/000000000000000000000000`,
        body: { rev: 1, blocks },
      },
      { id: promptId, versionId: '000000000000000000000000' },
    );
    expect(ghost.status).toBe(401);

    setAs(alpha);
    const missingVersion = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/000000000000000000000000`,
        body: { rev: 1, blocks },
      },
      { id: promptId, versionId: '000000000000000000000000' },
    );
    expect(missingVersion.status).toBe(404);

    const del = await call(
      versionDelete,
      { method: 'DELETE', path: `/api/v1/prompts/${promptId}/versions/${version.id}` },
      { id: promptId, versionId: version.id },
    );
    expect(del.status).toBe(204);
    const afterDelete = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: { rev: 2, blocks },
      },
      { id: promptId, versionId: version.id },
    );
    expect(afterDelete.status).toBe(404);
  });

  it('兼容旧快照（无 rev 字段按 rev=1）；编辑最新快照后影响后续去重比较', async (ctx: TestContext) => {
    if (skipReason) return ctx.skip(skipReason);
    setAs(alpha);
    const { promptId, version } = await createCopiedVersion(alpha, '你好 {{name}}', { name: '甲' });
    // 模拟 2026-12-22 之前写入、没有 rev 字段的历史快照
    const raw = await PromptVersion.collection.updateOne(
      { _id: new (await import('mongoose')).Types.ObjectId(version.id) },
      { $unset: { rev: '' } },
    );
    expect(raw.modifiedCount).toBe(1);

    const patch = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: {
          rev: 1,
          blocks: [
            { id: 't1', type: 'text', text: '你好 ' },
            { id: 'b1', type: 'blank', key: 'name', label: '名字', input: 'short' },
          ],
          values: { name: '乙' },
        },
      },
      { id: promptId, versionId: version.id },
    );
    expect(patch.status).toBe(200);
    const edited = (await body<{ version: VersionDto }>(patch)).version;
    expect(edited.rev).toBe(2);
    expect(edited.compiledText).toBe('你好 乙');

    // 编辑后的最新快照 hash = contentHash('你好 乙') → 相同内容去重命中（200，不新增版本）
    const dedupe = await call(
      copiesPost,
      {
        method: 'POST',
        path: `/api/v1/prompts/${promptId}/copies`,
        body: { rev: 1, values: { name: '乙' } },
      },
      { id: promptId },
    );
    expect(dedupe.status).toBe(200);
    const dedupeBody = await body<{
      deduped: boolean;
      dedupeOfVersionNo: number;
      copyCount: number;
    }>(dedupe);
    expect(dedupeBody).toMatchObject({ deduped: true, dedupeOfVersionNo: version.versionNo });
    expect(await PromptVersion.countDocuments({ templateId: promptId })).toBe(1);

    // 原内容 '你好 甲' 不再与最新 hash 相同 → 创建 V2
    const original = await call(
      copiesPost,
      {
        method: 'POST',
        path: `/api/v1/prompts/${promptId}/copies`,
        body: { rev: 1, values: { name: '甲' } },
      },
      { id: promptId },
    );
    expect(original.status).toBe(201);
    const originalBody = await body<{ deduped: boolean; version: { versionNo: number } }>(original);
    expect(originalBody.deduped).toBe(false);
    expect(originalBody.version.versionNo).toBe(2);

    // 再编辑较旧的 V1（不是最新）→ 不影响去重：'你好 甲' 仍与最新 V2 比较并去重
    const oldEdit = await call(
      versionPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${promptId}/versions/${version.id}`,
        body: {
          rev: 2,
          blocks: [
            { id: 't1', type: 'text', text: '你好 ' },
            { id: 'b1', type: 'blank', key: 'name', label: '名字', input: 'short' },
          ],
          values: { name: '丙' },
        },
      },
      { id: promptId, versionId: version.id },
    );
    expect(oldEdit.status).toBe(200);
    const stillDedupe = await call(
      copiesPost,
      {
        method: 'POST',
        path: `/api/v1/prompts/${promptId}/copies`,
        body: { rev: 1, values: { name: '甲' } },
      },
      { id: promptId },
    );
    expect(stillDedupe.status).toBe(200);
    expect((await body<{ deduped: boolean }>(stillDedupe)).deduped).toBe(true);
    expect(await PromptVersion.countDocuments({ templateId: promptId })).toBe(2);
  });
});
