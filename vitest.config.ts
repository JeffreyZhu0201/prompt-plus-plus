import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  // 项目目录是挂载盘，node_modules 内 unlink 会 EPERM；缓存放沙箱本地 /tmp
  cacheDir: '/tmp/promptpp-vitest-cache-m3',
  oxc: {
    jsx: { runtime: 'automatic' },
  },
  resolve: {
    alias: [
      { find: '@', replacement: root },
      // Next 15 的 package.json 没有 exports map，Node ESM 无法解析无扩展名的 next/server
      { find: /^next\/server$/, replacement: `${root}node_modules/next/server.js` },
      // server-only 在 react-server 条件外会抛错，测试里换成空模块
      { find: /^server-only$/, replacement: `${root}node_modules/server-only/empty.js` },
    ],
  },
  test: {
    // Vitest 5 的模块缓存默认写 node_modules/.vitest-cache；同样移出挂载盘
    fsModuleCachePath: '/tmp/promptpp-vitest-cache-m3/fs-module-cache',
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    server: {
      deps: {
        // next-auth 是 ESM 外部依赖，需经 Vite 解析才能命中 next/server 别名
        inline: ['next-auth', '@auth/core'],
      },
    },
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
