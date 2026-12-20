/** 测试环境变量（在任何模块导入前执行）。 */
process.env.AUTH_SECRET ??= 'vitest-only-secret-please-do-not-use-in-production';
process.env.AUTH_URL ??= 'http://localhost:3000';
process.env.RATE_LIMIT_DISABLED = '0';
