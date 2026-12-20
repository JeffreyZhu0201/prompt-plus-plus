import { ZodError } from 'zod';
import type { ZodType } from 'zod';

/**
 * 统一错误包络（PLAN §5.5）：
 * `{ error: { code, message, fields? } }`，错误不回传堆栈。
 */

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'REV_REQUIRED'
  | 'REV_CONFLICT'
  | 'CATEGORY_NOT_EMPTY'
  | 'CATEGORY_NAME_TAKEN'
  | 'EMAIL_TAKEN'
  | 'INVALID_CREDENTIALS'
  | 'LIMIT_EXCEEDED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

const DEFAULT_MESSAGES: Record<ApiErrorCode, string> = {
  UNAUTHENTICATED: '未登录或会话已过期',
  FORBIDDEN: '没有权限执行此操作',
  NOT_FOUND: '资源不存在',
  VALIDATION_FAILED: '请求参数有误',
  REV_REQUIRED: '请求缺少 rev',
  REV_CONFLICT: '模板已在其他位置更新',
  CATEGORY_NOT_EMPTY: '分类仍包含内容，请指定处理策略',
  CATEGORY_NAME_TAKEN: '同级已存在同名分类',
  EMAIL_TAKEN: '该邮箱已被注册',
  INVALID_CREDENTIALS: '邮箱或密码不正确',
  LIMIT_EXCEEDED: '内容超出长度或数量限制',
  RATE_LIMITED: '尝试过于频繁，请稍后再试',
  INTERNAL: '服务器内部错误',
};

export type ApiErrorOptions = {
  fields?: Record<string, string>;
  retryAfterSeconds?: number;
  cause?: unknown;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fields?: Record<string, string>;
  readonly retryAfterSeconds?: number;

  constructor(status: number, code: ApiErrorCode, message?: string, options: ApiErrorOptions = {}) {
    super(message ?? DEFAULT_MESSAGES[code], { cause: options.cause });
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = options.fields;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export type ApiErrorBody = {
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string>;
  };
};

export function apiErrorBody(error: ApiError): ApiErrorBody {
  return {
    error: {
      code: error.code,
      message: error.message,
      ...(error.fields ? { fields: error.fields } : {}),
    },
  };
}

export function zodFields(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path.map((part) => String(part)).join('.') || '_';
    if (!fields[path]) fields[path] = issue.message;
  }
  return fields;
}

/**
 * zod 校验：`too_big`（超上限）映射为 413 LIMIT_EXCEEDED，其余为 400。
 * 这样请求体校验与 §4.6 的「超限 413」保持一致。
 */
export function parseOrThrow<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const fields = zodFields(result.error);
  const tooBig = result.error.issues.some((issue) => issue.code === 'too_big');
  throw new ApiError(
    tooBig ? 413 : 400,
    tooBig ? 'LIMIT_EXCEEDED' : 'VALIDATION_FAILED',
    tooBig ? DEFAULT_MESSAGES.LIMIT_EXCEEDED : DEFAULT_MESSAGES.VALIDATION_FAILED,
    { fields },
  );
}

export function assertLimit(condition: boolean, field: string, message: string) {
  if (!condition)
    throw new ApiError(413, 'LIMIT_EXCEEDED', message, { fields: { [field]: message } });
}
