/**
 * 限额常量（PLAN §4.6）。请求体校验、编译与 UI 共用同一组数值。
 */
export const LIMITS = {
  title: 80,
  description: 280,
  rawTemplate: 32768,
  compiledText: 65536,
  blanks: 50,
  blocks: 200,
  categoryName: 40,
  categoryDepth: 2,
  tags: 8,
  tagLength: 16,
  blankLabel: 24,
  blankHint: 80,
  blankOptions: 20,
  blankKeyLength: 24,
  pageSize: 20,
  maxPageSize: 100,
  userName: 40,
  workspaceName: 60,
  passwordMin: 10,
  passwordMax: 128,
  loginAttempts: 10,
  loginWindowMs: 10 * 60 * 1000,
} as const;
