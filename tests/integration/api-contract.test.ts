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

import { POST as registerRoute } from '@/app/api/v1/auth/register/route';
import { POST as loginRoute } from '@/app/api/v1/auth/login/route';
import { POST as logoutRoute } from '@/app/api/v1/auth/logout/route';
import { GET as meGet, PATCH as mePatch } from '@/app/api/v1/me/route';
import { POST as passwordRoute } from '@/app/api/v1/me/password/route';
import { GET as workspacesGet, POST as workspacesPost } from '@/app/api/v1/workspaces/route';
import { GET as workspaceGet, PATCH as workspacePatch } from '@/app/api/v1/workspaces/[id]/route';
import { GET as categoriesGet, POST as categoriesPost } from '@/app/api/v1/categories/route';
import {
  DELETE as categoryDelete,
  PATCH as categoryPatch,
} from '@/app/api/v1/categories/[id]/route';
import { GET as promptsGet, POST as promptsPost } from '@/app/api/v1/prompts/route';
import {
  DELETE as promptDelete,
  GET as promptGet,
  PATCH as promptPatch,
} from '@/app/api/v1/prompts/[id]/route';
import { POST as compileRoute } from '@/app/api/v1/prompts/[id]/compile/route';
import { GET as versionsGet } from '@/app/api/v1/prompts/[id]/versions/route';

import { authenticateCredentials } from '@/lib/auth/authenticate';
import { resetLoginRateLimiter } from '@/lib/auth/rate-limit';
import { User } from '@/lib/db/models';

import { createTenant, addMember, TEST_PASSWORD, type TestTenant } from './fixtures';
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
  options: {
    method?: string;
    path: string;
    body?: unknown;
    headers?: Record<string, string>;
  },
  params: Record<string, string> = {},
): Promise<Response> {
  const fn = handler as Handler;
  const request = new Request(`${BASE}${options.path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...options.headers,
    },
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
let categoryTenant: TestTenant;
let promptTenant: TestTenant;
let passwordTenant: TestTenant;
let viewer: { id: string; email: string; name: string };
let promptViewer: { id: string; email: string; name: string };

beforeAll(async () => {
  try {
    db = await startTestDatabase();
  } catch (error) {
    skipReason = `${mongoAvailabilityReason()}：${error instanceof Error ? error.message : String(error)}`;
    console.warn(`[api-contract] 集成测试跳过：${skipReason}`);
    return;
  }
  alpha = await createTenant('api-alpha');
  beta = await createTenant('api-beta');
  categoryTenant = await createTenant('api-cat');
  promptTenant = await createTenant('api-prompt');
  passwordTenant = await createTenant('api-password');
  viewer = await addMember(alpha.workspace._id.toString(), 'viewer@example.com', 'viewer');
  promptViewer = await addMember(
    promptTenant.workspace._id.toString(),
    'prompt-viewer@example.com',
    'viewer',
  );
});

afterAll(async () => {
  await db?.stop();
});

beforeEach(() => {
  resetLoginRateLimiter();
  if (db && alpha) setAs(alpha);
});

function needsDb(ctx: TestContext): boolean {
  if (!db) {
    ctx.skip(skipReason);
    return false;
  }
  return true;
}

describe('POST /api/v1/auth/register', () => {
  it('201 初始化租户 + 自动登录 cookie', async (ctx) => {
    if (!needsDb(ctx)) return;
    const email = 'api-register@example.com';
    const response = await call(registerRoute, {
      method: 'POST',
      path: '/api/v1/auth/register',
      body: { email: `  ${email.toUpperCase()}  `, password: TEST_PASSWORD, name: '新用户' },
    });

    expect(response.status).toBe(201);
    const payload = await body<{
      user: { id: string; email: string; name: string };
      workspace: { slug: string; settings: { defaultCategoryId: string | null } };
    }>(response);
    expect(payload.user.email).toBe(email);
    expect(payload.workspace.slug).toMatch(/^ws-[\w-]{8}$/);
    expect(payload.workspace.settings.defaultCategoryId).toBeTruthy();

    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/authjs\.session-token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Max-Age=2592000/i);

    const stored = await User.findOne({ email }).lean();
    expect(stored).not.toBeNull();
    expect(stored!.passwordHash).toBeUndefined(); // select:false
  });

  it('重复邮箱 → 409 EMAIL_TAKEN', async (ctx) => {
    if (!needsDb(ctx)) return;
    const bodyData = { email: 'api-dup@example.com', password: TEST_PASSWORD, name: '重复' };
    expect(
      (await call(registerRoute, { method: 'POST', path: '/api/v1/auth/register', body: bodyData }))
        .status,
    ).toBe(201);
    const second = await call(registerRoute, {
      method: 'POST',
      path: '/api/v1/auth/register',
      body: bodyData,
    });
    expect(second.status).toBe(409);
    expect((await body(second)).error).toMatchObject({ code: 'EMAIL_TAKEN' });
  });

  it('密码过短 → 400 且 fields 指明 password', async (ctx) => {
    if (!needsDb(ctx)) return;
    const response = await call(registerRoute, {
      method: 'POST',
      path: '/api/v1/auth/register',
      body: { email: 'api-short@example.com', password: 'short', name: '短密码' },
    });
    expect(response.status).toBe(400);
    const payload = await body<{ error: { code: string; fields?: Record<string, string> } }>(
      response,
    );
    expect(payload.error.code).toBe('VALIDATION_FAILED');
    expect(payload.error.fields?.password).toBeTruthy();
  });
});

describe('POST /api/v1/auth/login + logout', () => {
  it('正确密码 → 200 + workspaces + cookie', async (ctx) => {
    if (!needsDb(ctx)) return;
    const response = await call(loginRoute, {
      method: 'POST',
      path: '/api/v1/auth/login',
      body: { email: alpha.user.email.toUpperCase(), password: TEST_PASSWORD },
    });
    expect(response.status).toBe(200);
    const payload = await body<{ workspaces: Array<{ slug: string; role: string }> }>(response);
    expect(payload.workspaces[0]).toMatchObject({
      slug: alpha.workspace.slug,
      role: 'owner',
    });
    expect(response.headers.get('set-cookie')).toMatch(/authjs\.session-token=/);
  });

  it('错误密码 → 401 INVALID_CREDENTIALS', async (ctx) => {
    if (!needsDb(ctx)) return;
    const response = await call(loginRoute, {
      method: 'POST',
      path: '/api/v1/auth/login',
      body: { email: alpha.user.email, password: 'wrong-password-for-test' },
    });
    expect(response.status).toBe(401);
    expect((await body(response)).error).toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('10 次/10 分钟 → 第 11 次 429 + Retry-After', async (ctx) => {
    if (!needsDb(ctx)) return;
    resetLoginRateLimiter();
    let last: Response | null = null;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      last = await call(loginRoute, {
        method: 'POST',
        path: '/api/v1/auth/login',
        body: { email: alpha.user.email, password: 'wrong-password-for-test' },
        headers: { 'x-forwarded-for': '203.0.113.9' },
      });
    }
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await body(last!)).error).toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('退出 → 204 且 cookie Max-Age=0', async (ctx) => {
    if (!needsDb(ctx)) return;
    const response = await call(logoutRoute, { method: 'POST', path: '/api/v1/auth/logout' });
    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toMatch(/Max-Age=0/i);
  });
});

describe('GET/PATCH /api/v1/me + POST /me/password', () => {
  it('未登录 → 401', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(null);
    const response = await call(meGet, { path: '/api/v1/me' });
    expect(response.status).toBe(401);
    expect((await body(response)).error).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('GET → user + workspaces + preferences，且不含 passwordHash', async (ctx) => {
    if (!needsDb(ctx)) return;
    const response = await call(meGet, { path: '/api/v1/me' });
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain('passwordHash');
    const payload = JSON.parse(text) as {
      user: { id: string; email: string };
      workspaces: unknown[];
      preferences: { theme: string; bodySize: number };
    };
    expect(payload.user.id).toBe(alpha.user._id.toString());
    expect(payload.workspaces.length).toBeGreaterThan(0);
    expect(payload.preferences.bodySize).toBe(14);
  });

  it('PATCH 昵称与主题 → 200', async (ctx) => {
    if (!needsDb(ctx)) return;
    const response = await call(mePatch, {
      method: 'PATCH',
      path: '/api/v1/me',
      body: { name: '改名后', theme: 'dark' },
    });
    expect(response.status).toBe(200);
    expect((await body(response)).user).toMatchObject({ name: '改名后', theme: 'dark' });
  });

  it('改密码：当前密码错误 → 400；正确 → 204 且新密码可登录', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(passwordTenant);
    const newPassword = 'new-password-for-test-1';
    const wrong = await call(passwordRoute, {
      method: 'POST',
      path: '/api/v1/me/password',
      body: { currentPassword: 'not-the-password', newPassword },
    });
    expect(wrong.status).toBe(400);

    const open = await call(passwordRoute, {
      method: 'POST',
      path: '/api/v1/me/password',
      body: { currentPassword: TEST_PASSWORD, newPassword },
    });
    expect(open.status).toBe(204);

    const authenticated = await authenticateCredentials({
      email: passwordTenant.user.email,
      password: newPassword,
    });
    expect(authenticated?.id).toBe(passwordTenant.user._id.toString());
  });
});

describe('/api/v1/workspaces', () => {
  it('GET → 当前用户工作区列表', async (ctx) => {
    if (!needsDb(ctx)) return;
    const response = await call(workspacesGet, { path: '/api/v1/workspaces' });
    expect(response.status).toBe(200);
    const payload = await body<{ items: Array<{ slug: string; role: string }> }>(response);
    expect(payload.items.map((item) => item.slug)).toContain(alpha.workspace.slug);
  });

  it('POST → 201 新工作区 + owner', async (ctx) => {
    if (!needsDb(ctx)) return;
    const response = await call(workspacesPost, {
      method: 'POST',
      path: '/api/v1/workspaces',
      body: { name: '第二个空间' },
    });
    expect(response.status).toBe(201);
    const payload = await body<{ workspace: { slug: string }; role: string }>(response);
    expect(payload.workspace.slug).toMatch(/^ws-/);
    expect(payload.role).toBe('owner');
  });

  it('GET/:id → workspace + role + memberCount；PATCH owner 改名', async (ctx) => {
    if (!needsDb(ctx)) return;
    const id = alpha.workspace._id.toString();
    const detail = await call(workspaceGet, { path: `/api/v1/workspaces/${id}` }, { id });
    expect(detail.status).toBe(200);
    const payload = await body<{ role: string; memberCount: number }>(detail);
    expect(payload.role).toBe('owner');
    expect(payload.memberCount).toBeGreaterThanOrEqual(2);

    const patched = await call(
      workspacePatch,
      { method: 'PATCH', path: `/api/v1/workspaces/${id}`, body: { name: '改名空间' } },
      { id },
    );
    expect(patched.status).toBe(200);
    expect((await body(patched)).workspace).toMatchObject({ name: '改名空间' });
  });

  it('viewer PATCH → 403；跨租户 GET → 404', async (ctx) => {
    if (!needsDb(ctx)) return;
    const id = alpha.workspace._id.toString();
    setAs(alpha, viewer.id);
    const forbidden = await call(
      workspacePatch,
      { method: 'PATCH', path: `/api/v1/workspaces/${id}`, body: { name: '越权' } },
      { id },
    );
    expect(forbidden.status).toBe(403);

    setAs(beta);
    const hidden = await call(workspaceGet, { path: `/api/v1/workspaces/${id}` }, { id });
    expect(hidden.status).toBe(404);
  });
});

describe('/api/v1/categories', () => {
  let childId = '';
  let grandchildId = '';

  it('GET → tree（3 个根）', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(categoryTenant);
    const workspaceId = categoryTenant.workspace._id.toString();
    const response = await call(categoriesGet, {
      path: `/api/v1/categories?workspaceId=${workspaceId}`,
    });
    expect(response.status).toBe(200);
    const payload = await body<{ tree: Array<{ name: string; children: unknown[] }> }>(response);
    expect(payload.tree).toHaveLength(3);
    expect(payload.tree.map((node) => node.name)).toEqual(['我的模板', '写作', '工作']);
  });

  it('POST 根分类 201；同级重名 409', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(categoryTenant);
    const workspaceId = categoryTenant.workspace._id.toString();
    const created = await call(categoriesPost, {
      method: 'POST',
      path: '/api/v1/categories',
      body: { workspaceId, name: '生活' },
    });
    expect(created.status).toBe(201);
    const duplicate = await call(categoriesPost, {
      method: 'POST',
      path: '/api/v1/categories',
      body: { workspaceId, name: '生活' },
    });
    expect(duplicate.status).toBe(409);
    expect((await body(duplicate)).error).toMatchObject({ code: 'CATEGORY_NAME_TAKEN' });
  });

  it('最多 3 级：第 4 级 → 413', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(categoryTenant);
    const workspaceId = categoryTenant.workspace._id.toString();
    const writingId = categoryTenant.categories.writing._id.toString();

    const child = await call(categoriesPost, {
      method: 'POST',
      path: '/api/v1/categories',
      body: { workspaceId, parentId: writingId, name: '子类' },
    });
    expect(child.status).toBe(201);
    childId = (await body<{ category: { id: string } }>(child)).category.id;

    const grandchild = await call(categoriesPost, {
      method: 'POST',
      path: '/api/v1/categories',
      body: { workspaceId, parentId: childId, name: '孙类' },
    });
    expect(grandchild.status).toBe(201);
    grandchildId = (await body<{ category: { id: string } }>(grandchild)).category.id;

    const tooDeep = await call(categoriesPost, {
      method: 'POST',
      path: '/api/v1/categories',
      body: { workspaceId, parentId: grandchildId, name: '曾孙类' },
    });
    expect(tooDeep.status).toBe(413);
    expect((await body(tooDeep)).error).toMatchObject({ code: 'LIMIT_EXCEEDED' });
  });

  it('PATCH 改名同步 path；移到自己的子树 → 400；跨租户 → 404', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(categoryTenant);
    const renamed = await call(
      categoryPatch,
      { method: 'PATCH', path: `/api/v1/categories/${childId}`, body: { name: '子类改名' } },
      { id: childId },
    );
    expect(renamed.status).toBe(200);
    const category = (await body<{ category: { name: string; path: string } }>(renamed)).category;
    expect(category.name).toBe('子类改名');
    expect(category.path).toBe('写作/子类改名');

    const writingId = categoryTenant.categories.writing._id.toString();
    const cycle = await call(
      categoryPatch,
      { method: 'PATCH', path: `/api/v1/categories/${writingId}`, body: { parentId: childId } },
      { id: writingId },
    );
    expect(cycle.status).toBe(400);

    setAs(beta);
    const hidden = await call(
      categoryPatch,
      { method: 'PATCH', path: `/api/v1/categories/${childId}`, body: { name: '越权' } },
      { id: childId },
    );
    expect(hidden.status).toBe(404);
  });

  it('DELETE 非空且无策略 → 409；reparent → 移动模板；archive → 归档模板', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(categoryTenant);
    const workspaceId = categoryTenant.workspace._id.toString();
    const writingId = categoryTenant.categories.writing._id.toString();
    const workId = categoryTenant.categories.work._id.toString();

    const conflict = await call(
      categoryDelete,
      { method: 'DELETE', path: `/api/v1/categories/${writingId}` },
      { id: writingId },
    );
    expect(conflict.status).toBe(409);
    expect((await body(conflict)).error).toMatchObject({ code: 'CATEGORY_NOT_EMPTY' });

    const reparented = await call(
      categoryDelete,
      { method: 'DELETE', path: `/api/v1/categories/${writingId}?strategy=reparent` },
      { id: writingId },
    );
    expect(reparented.status).toBe(200);
    expect((await body(reparented)).movedTemplates).toBe(1);

    const promptResponse = await call(
      promptGet,
      { path: `/api/v1/prompts/${categoryTenant.prompt._id.toString()}` },
      { id: categoryTenant.prompt._id.toString() },
    );
    expect(promptResponse.status).toBe(200);
    expect((await body(promptResponse)).prompt).toMatchObject({
      categoryId: categoryTenant.categories.myTemplates._id.toString(),
    });

    // 在「工作」建一个模板，再 archive 分类
    const created = await call(promptsPost, {
      method: 'POST',
      path: '/api/v1/prompts',
      body: {
        workspaceId,
        categoryId: workId,
        title: '待归档',
        rawTemplate: '归档测试',
      },
    });
    expect(created.status).toBe(201);
    const createdId = (await body<{ prompt: { id: string } }>(created)).prompt.id;

    const archived = await call(
      categoryDelete,
      { method: 'DELETE', path: `/api/v1/categories/${workId}?strategy=archive` },
      { id: workId },
    );
    expect(archived.status).toBe(200);
    expect((await body(archived)).movedTemplates).toBe(1);

    const gone = await call(promptGet, { path: `/api/v1/prompts/${createdId}` }, { id: createdId });
    expect(gone.status).toBe(404);
  });
});

describe('/api/v1/prompts', () => {
  it('POST 201：blocks + rawTemplate 镜像；viewer 403', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(promptTenant);
    const workspaceId = promptTenant.workspace._id.toString();
    const response = await call(promptsPost, {
      method: 'POST',
      path: '/api/v1/prompts',
      body: {
        workspaceId,
        categoryId: promptTenant.categories.writing._id.toString(),
        title: '新建模板',
        description: '描述',
        rawTemplate: '你好 {{name}}，今天是 {{day}}。',
      },
    });
    expect(response.status).toBe(201);
    const prompt = (
      await body<{
        prompt: {
          id: string;
          rev: number;
          rawTemplate: string;
          blocks: Array<Record<string, unknown>>;
        };
      }>(response)
    ).prompt;
    expect(prompt.rev).toBe(1);
    expect(prompt.rawTemplate).toBe('你好 {{name}}，今天是 {{day}}。');
    expect(prompt.blocks.filter((block) => block.type === 'blank')).toHaveLength(2);

    setAs(promptTenant, promptViewer.id);
    const forbidden = await call(promptsPost, {
      method: 'POST',
      path: '/api/v1/prompts',
      body: {
        workspaceId,
        categoryId: promptTenant.categories.writing._id.toString(),
        title: 'x',
        rawTemplate: 'y',
      },
    });
    expect(forbidden.status).toBe(403);
  });

  it('GET 列表 + 搜索 + cursor 分页', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(promptTenant);
    const workspaceId = promptTenant.workspace._id.toString();

    for (let index = 0; index < 3; index += 1) {
      await call(promptsPost, {
        method: 'POST',
        path: '/api/v1/prompts',
        body: {
          workspaceId,
          categoryId: promptTenant.categories.work._id.toString(),
          title: `分页模板 ${index}`,
          rawTemplate: `正文 ${index}`,
        },
      });
    }

    const first = await call(promptsGet, {
      path: `/api/v1/prompts?workspaceId=${workspaceId}&limit=2`,
    });
    expect(first.status).toBe(200);
    const page1 = await body<{ items: Array<{ id: string }>; nextCursor: string | null }>(first);
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();

    const second = await call(promptsGet, {
      path: `/api/v1/prompts?workspaceId=${workspaceId}&limit=2&cursor=${page1.nextCursor}`,
    });
    const page2 = await body<{ items: Array<{ id: string }> }>(second);
    expect(page2.items.length).toBeGreaterThan(0);
    expect(page2.items.map((item) => item.id)).not.toEqual(page1.items.map((item) => item.id));

    const searched = await call(promptsGet, {
      path: `/api/v1/prompts?workspaceId=${workspaceId}&q=${encodeURIComponent('分页模板')}`,
    });
    expect((await body<{ items: unknown[] }>(searched)).items.length).toBe(3);

    const badCursor = await call(promptsGet, {
      path: `/api/v1/prompts?workspaceId=${workspaceId}&cursor=not-a-cursor`,
    });
    expect(badCursor.status).toBe(400);
  });

  it('PATCH：缺 rev → 400；rev 冲突 → 409；正常 → rev+1', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(promptTenant);
    const id = promptTenant.prompt._id.toString();

    const missing = await call(
      promptPatch,
      { method: 'PATCH', path: `/api/v1/prompts/${id}`, body: { title: '无 rev' } },
      { id },
    );
    expect(missing.status).toBe(400);
    expect((await body(missing)).error).toMatchObject({ code: 'REV_REQUIRED' });

    const current = promptTenant.prompt as unknown as { rev: number };
    const updated = await call(
      promptPatch,
      {
        method: 'PATCH',
        path: `/api/v1/prompts/${id}`,
        body: { rev: current.rev, rawTemplate: '更新后的 {{topic}}' },
      },
      { id },
    );
    expect(updated.status).toBe(200);
    const payload = await body<{ prompt: { rev: number; rawTemplate: string } }>(updated);
    expect(payload.prompt.rev).toBe(current.rev + 1);
    expect(payload.prompt.rawTemplate).toBe('更新后的 {{topic}}');

    const stale = await call(
      promptPatch,
      { method: 'PATCH', path: `/api/v1/prompts/${id}`, body: { rev: 1, title: '旧 rev' } },
      { id },
    );
    expect(stale.status).toBe(409);
    expect((await body(stale)).error).toMatchObject({ code: 'REV_CONFLICT' });
  });

  it('POST compile → compiledText/missing/warnings', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(promptTenant);
    const id = promptTenant.prompt._id.toString();
    const response = await call(
      compileRoute,
      {
        method: 'POST',
        path: `/api/v1/prompts/${id}/compile`,
        body: { values: { topic: '咖啡', unknown: '多余' } },
      },
      { id },
    );
    expect(response.status).toBe(200);
    const result = await body<{
      compiledText: string;
      missing: string[];
      charCount: number;
      warnings: Array<{ code: string; key: string }>;
    }>(response);
    expect(result.compiledText).toBe('更新后的 咖啡');
    expect(result.missing).toEqual([]);
    expect(result.warnings).toEqual([{ code: 'UNKNOWN_KEY', key: 'unknown' }]);
    expect(result.charCount).toBe(Array.from(result.compiledText).length);
  });

  it('GET /versions 返回只读摘要（不含 compiledText）；跨租户 404；非法 cursor 400', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(promptTenant);
    const id = promptTenant.prompt._id.toString();

    const response = await call(versionsGet, { path: `/api/v1/prompts/${id}/versions` }, { id });
    expect(response.status).toBe(200);
    const payload = await body<{
      items: Array<Record<string, unknown>>;
      nextCursor: string | null;
    }>(response);
    expect(payload.items.length).toBeGreaterThanOrEqual(1);
    expect(payload.items[0]).toMatchObject({ templateId: id, versionNo: 1, charCount: 14 });
    expect(payload.items[0]).not.toHaveProperty('compiledText');
    expect(payload.items[0]).not.toHaveProperty('values');
    expect(payload.nextCursor).toBeNull();

    setAs(beta);
    const hidden = await call(versionsGet, { path: `/api/v1/prompts/${id}/versions` }, { id });
    expect(hidden.status).toBe(404);

    setAs(promptTenant);
    const badCursor = await call(
      versionsGet,
      { path: `/api/v1/prompts/${id}/versions?cursor=bad` },
      { id },
    );
    expect(badCursor.status).toBe(400);
    expect((await body(badCursor)).error).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('DELETE → 204 且再读 404；跨租户 GET → 404；超长 → 413', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(promptTenant);
    const id = promptTenant.prompt._id.toString();

    setAs(beta);
    const hidden = await call(promptGet, { path: `/api/v1/prompts/${id}` }, { id });
    expect(hidden.status).toBe(404);

    setAs(promptTenant);
    const deleted = await call(
      promptDelete,
      { method: 'DELETE', path: `/api/v1/prompts/${id}` },
      { id },
    );
    expect(deleted.status).toBe(204);
    const gone = await call(promptGet, { path: `/api/v1/prompts/${id}` }, { id });
    expect(gone.status).toBe(404);

    const tooLong = await call(promptsPost, {
      method: 'POST',
      path: '/api/v1/prompts',
      body: {
        workspaceId: promptTenant.workspace._id.toString(),
        categoryId: promptTenant.categories.writing._id.toString(),
        title: '超长',
        rawTemplate: 'a'.repeat(32_769),
      },
    });
    expect(tooLong.status).toBe(413);
    expect((await body(tooLong)).error).toMatchObject({ code: 'LIMIT_EXCEEDED' });
  });

  it('跨租户写模板 → 404（workspace 非成员）', async (ctx) => {
    if (!needsDb(ctx)) return;
    setAs(beta);
    const response = await call(promptsPost, {
      method: 'POST',
      path: '/api/v1/prompts',
      body: {
        workspaceId: promptTenant.workspace._id.toString(),
        categoryId: promptTenant.categories.writing._id.toString(),
        title: '越权',
        rawTemplate: 'x',
      },
    });
    expect(response.status).toBe(404);
  });
});

describe('/api/v1/categories reparent children', () => {
  it('无模板但有子分类：无策略 409，reparent 把子分类挂到回退分类下', async (ctx) => {
    if (!needsDb(ctx)) return;
    const tenant = await createTenant('api-cat-reparent');
    setAs(tenant);
    const workspaceId = tenant.workspace._id.toString();

    const created = await call(categoriesPost, {
      method: 'POST',
      path: '/api/v1/categories',
      body: { workspaceId, name: '空父' },
    });
    expect(created.status).toBe(201);
    const parentId = (await body<{ category: { id: string } }>(created)).category.id;

    const child = await call(categoriesPost, {
      method: 'POST',
      path: '/api/v1/categories',
      body: { workspaceId, parentId, name: '子类' },
    });
    expect(child.status).toBe(201);
    const childId = (await body<{ category: { id: string } }>(child)).category.id;

    const noStrategy = await call(
      categoryDelete,
      { method: 'DELETE', path: `/api/v1/categories/${parentId}` },
      { id: parentId },
    );
    expect(noStrategy.status).toBe(409);
    expect((await body(noStrategy)).error).toMatchObject({ code: 'CATEGORY_NOT_EMPTY' });

    const deleted = await call(
      categoryDelete,
      { method: 'DELETE', path: `/api/v1/categories/${parentId}?strategy=reparent` },
      { id: parentId },
    );
    expect(deleted.status).toBe(200);

    const treeResponse = await call(categoriesGet, {
      path: `/api/v1/categories?workspaceId=${workspaceId}`,
    });
    expect(treeResponse.status).toBe(200);
    const tree = (
      await body<{
        tree: Array<{ id: string; children: Array<{ id: string; name: string }> }>;
      }>(treeResponse)
    ).tree;
    const moved = tree.flatMap((node) => node.children).find((node) => node.id === childId);
    expect(moved).toMatchObject({ name: '子类' });
  });
});
