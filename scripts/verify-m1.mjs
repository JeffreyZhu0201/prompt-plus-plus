#!/usr/bin/env node
/**
 * M1 端到端验收（npm run verify:m1）。
 *
 * 1. 用 mongodb-memory-server 或 MONGODB_URI/MONGODB_URI_TEST 准备数据库；
 * 2. 依次执行 db:indexes ×2（幂等）、db:seed ×2（无重复）、migrate ×2；
 * 3. 若未提供 VERIFY_BASE_URL，则用 `next dev -p 3100` 启动临时实例；
 * 4. 通过 HTTP 走一遍：注册 → 登录（错误/正确）→ 分类 → 模板 → rev 冲突 → 编译 → 退出。
 *
 * 失败时以非 0 退出，并逐项打印 PASS/FAIL。不会修改用户已有数据。
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

import mongoose from 'mongoose';

const steps = [];
let failures = 0;

function record(name, ok, detail = '') {
  steps.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function run(command, args, env) {
  const child = spawn(command, args, {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    stdio: 'pipe',
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  const code = await new Promise((resolve) => child.on('close', resolve));
  return { code, output };
}

async function main() {
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  let mongod = null;
  let server = null;
  let baseUrl = process.env.VERIFY_BASE_URL ?? '';

  try {
    let uri = process.env.MONGODB_URI ?? process.env.MONGODB_URI_TEST;
    if (!uri) {
      mongod = await MongoMemoryServer.create();
      uri = mongod.getUri('promptpp_verify');
    }
    const env = {
      ...process.env,
      MONGODB_URI: uri,
      MONGODB_DB: 'promptpp_verify',
      AUTH_SECRET: process.env.AUTH_SECRET ?? 'verify-m1-local-secret-not-for-production',
      AUTH_URL: process.env.AUTH_URL ?? 'http://127.0.0.1:3100',
      RATE_LIMIT_DISABLED: '0',
      NODE_ENV: process.env.NODE_ENV ?? 'development',
    };

    const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

    const indexes1 = await run(npx, ['tsx', 'scripts/db-indexes.ts'], env);
    record(
      'db:indexes 第 1 次',
      indexes1.code === 0,
      indexes1.code === 0 ? '' : indexes1.output.slice(-400),
    );

    const indexes2 = await run(npx, ['tsx', 'scripts/db-indexes.ts'], env);
    record(
      'db:indexes 第 2 次（幂等）',
      indexes2.code === 0,
      indexes2.code === 0 ? '' : indexes2.output.slice(-400),
    );

    const seed1 = await run(npx, ['tsx', 'scripts/db-seed.ts'], env);
    record('db:seed 第 1 次', seed1.code === 0, seed1.code === 0 ? '' : seed1.output.slice(-400));

    const seed2 = await run(npx, ['tsx', 'scripts/db-seed.ts'], env);
    record(
      'db:seed 第 2 次（无重复）',
      seed2.code === 0,
      seed2.code === 0 ? '' : seed2.output.slice(-400),
    );

    if (seed1.code === 0 && seed2.code === 0) {
      await mongoose.connect(uri, { dbName: 'promptpp_verify', serverSelectionTimeoutMS: 5000 });
      const seedWorkspace = await mongoose.connection
        .collection('workspaces')
        .findOne({ slug: 'ws-demo-seed' });
      const seedTemplates = await mongoose.connection
        .collection('prompttemplates')
        .countDocuments({ workspaceId: seedWorkspace?._id ?? null, deletedAt: null });
      const seedCategories = await mongoose.connection.collection('categories').countDocuments({
        workspaceId: seedWorkspace?._id ?? null,
        deletedAt: null,
        parentId: null,
      });
      record(
        '种子数据不重复（6 模板 / 3 根分类）',
        seedTemplates === 6 && seedCategories === 3,
        `templates=${seedTemplates}, categories=${seedCategories}`,
      );
      await mongoose.disconnect();
    }

    const migrate1 = await run(npx, ['tsx', 'scripts/migrate.ts', 'up'], env);
    const migrate2 = await run(npx, ['tsx', 'scripts/migrate.ts', 'up'], env);
    record(
      'migrate 幂等',
      migrate1.code === 0 && migrate2.code === 0,
      migrate1.code === 0 && migrate2.code === 0
        ? ''
        : (migrate1.output + migrate2.output).slice(-400),
    );

    if (!baseUrl) {
      baseUrl = 'http://127.0.0.1:3100';
      const dev = spawn(npx, ['next', 'dev', '-p', '3100'], {
        cwd: process.cwd(),
        env,
        stdio: 'pipe',
      });
      dev.stdout.on('data', () => {});
      dev.stderr.on('data', () => {});
      server = dev;

      let healthy = false;
      for (let attempt = 0; attempt < 90; attempt += 1) {
        await sleep(1000);
        try {
          const response = await fetch(`${baseUrl}/api/health`);
          if (response.ok) {
            healthy = true;
            break;
          }
        } catch {
          // 继续等待
        }
      }
      record('Next dev 启动 + /api/health', healthy);
      if (!healthy) throw new Error('Next dev 未能启动');
    }

    const call = async (path, options = {}) => {
      const response = await fetch(`${baseUrl}${path}`, {
        redirect: 'manual',
        ...options,
        headers: {
          ...(options.body ? { 'content-type': 'application/json' } : {}),
          ...(options.headers ?? {}),
        },
      });
      const text = await response.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        // HTML 响应
      }
      return { response, status: response.status, text, json };
    };

    const email = `verify-${Date.now()}@example.com`;
    const password = 'verify-m1-password-123';
    const registered = await call('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, name: '验收用户' }),
    });
    record('注册 201', registered.status === 201, `status=${registered.status}`);
    const setCookie = registered.response.headers.get('set-cookie') ?? '';
    const cookie = setCookie.split(';')[0];
    record('注册设置 httpOnly 会话 cookie', Boolean(cookie && setCookie.includes('HttpOnly')));

    const slug = registered.json?.workspace?.slug;
    const defaultCategoryId = registered.json?.workspace?.settings?.defaultCategoryId;
    record('注册返回工作区与默认分类', Boolean(slug && defaultCategoryId), `${slug}`);

    const anonymousPage = await call(`/w/${slug}`);
    const loginLocation = anonymousPage.response.headers.get('location') ?? '';
    record(
      '未登录访问工作台 → /login?next=',
      (anonymousPage.status === 302 || anonymousPage.status === 307) &&
        loginLocation.includes('/login') &&
        loginLocation.includes('next='),
      `status=${anonymousPage.status} location=${loginLocation}`,
    );

    const page = await call(`/w/${slug}`, { headers: { cookie } });
    record(
      '登录后进入工作台 200',
      page.status === 200 && page.text.includes('Prompt++'),
      `status=${page.status}`,
    );

    const me = await call('/api/v1/me', { headers: { cookie } });
    record(
      'GET /me 200 且不含 passwordHash',
      me.status === 200 && !me.text.includes('passwordHash'),
    );

    const categories = await call(
      `/api/v1/categories?workspaceId=${registered.json.workspace.id}`,
      {
        headers: { cookie },
      },
    );
    record('分类树 200', categories.status === 200);

    const workspaceId = registered.json.workspace.id;
    const category = await call('/api/v1/categories', {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({ workspaceId, name: `验收分类-${Date.now()}` }),
    });
    record('创建分类 201', category.status === 201, `status=${category.status}`);

    const prompt = await call('/api/v1/prompts', {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({
        workspaceId,
        categoryId: category.json?.category?.id ?? defaultCategoryId,
        title: '验收模板',
        rawTemplate: '你好 {{name}}，欢迎来到 {{city}}。',
      }),
    });
    record('创建模板 201', prompt.status === 201, `status=${prompt.status}`);

    const promptId = prompt.json?.prompt?.id;
    const rev = prompt.json?.prompt?.rev;
    const updated = await call(`/api/v1/prompts/${promptId}`, {
      method: 'PATCH',
      headers: { cookie },
      body: JSON.stringify({ rev, title: '验收模板（改）' }),
    });
    record(
      'PATCH rev 正确 → 200 且 rev+1',
      updated.status === 200 && updated.json?.prompt?.rev === rev + 1,
    );

    const conflict = await call(`/api/v1/prompts/${promptId}`, {
      method: 'PATCH',
      headers: { cookie },
      body: JSON.stringify({ rev, title: '旧 rev' }),
    });
    record(
      'PATCH 旧 rev → 409 REV_CONFLICT',
      conflict.status === 409 && conflict.json?.error?.code === 'REV_CONFLICT',
    );

    const compiled = await call(`/api/v1/prompts/${promptId}/compile`, {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({ values: { name: '小林', city: '上海' } }),
    });
    record(
      '编译 → compiledText / charCount',
      compiled.status === 200 && compiled.json?.compiledText === '你好 小林，欢迎来到 上海。',
    );

    const badLogin = await call('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'wrong-password-for-test' }),
    });
    record('错误密码 → 401', badLogin.status === 401);

    const goodLogin = await call('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    const loginCookie = (goodLogin.response.headers.get('set-cookie') ?? '').split(';')[0];
    record('正确密码 → 200 + 新 cookie', goodLogin.status === 200 && Boolean(loginCookie));

    const logout = await call('/api/v1/auth/logout', {
      method: 'POST',
      headers: { cookie: loginCookie },
    });
    record('退出 → 204', logout.status === 204);
  } finally {
    if (server) server.kill('SIGTERM');
    if (mongod) await mongod.stop().catch(() => undefined);
  }

  console.log(`\n${steps.length - failures}/${steps.length} 项通过，${failures} 项失败`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
