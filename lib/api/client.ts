import type { PromptScope, PromptSort } from '@/lib/workbench/types';
import { SORT_ORDER } from '@/lib/workbench/url-state';

/**
 * 浏览器端 API 客户端（M2）。
 * - 统一解析 `{ error: { code, message, fields } }` 错误包络（PLAN §5.1）；
 * - 把错误码翻译成面向用户的中文提示（工作台 toast / 行内错误共用）。
 */

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { fields?: Record<string, string>; retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fields = options.fields;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function isApiClientError(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError;
}

type ErrorEnvelope = {
  error?: { code?: string; message?: string; fields?: Record<string, string> };
};

export async function apiFetch<T>(input: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(input, {
      ...init,
      headers: {
        ...(init.body ? { 'content-type': 'application/json; charset=utf-8' } : {}),
        accept: 'application/json',
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', '网络异常，请检查连接后重试');
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const envelope = (payload ?? {}) as ErrorEnvelope;
    const retryHeader = Number(response.headers.get('retry-after'));
    const retryAfterSeconds =
      Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : undefined;
    throw new ApiClientError(
      response.status,
      envelope.error?.code ?? 'INTERNAL',
      envelope.error?.message ?? '',
      {
        ...(envelope.error?.fields ? { fields: envelope.error.fields } : {}),
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      },
    );
  }

  return payload as T;
}

const CODE_MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: '登录已过期，请重新登录',
  FORBIDDEN: '没有权限执行此操作',
  NOT_FOUND: '内容不存在或已删除',
  VALIDATION_FAILED: '请检查填写内容',
  REV_REQUIRED: '请求缺少版本号，请刷新后重试',
  REV_CONFLICT: '模板已在其他位置更新，请刷新最新内容后重试',
  CATEGORY_NAME_TAKEN: '同级已存在同名分类',
  CATEGORY_NOT_EMPTY: '分类仍包含模板，请选择移动或一并归档',
  EMAIL_TAKEN: '该邮箱已被注册',
  INVALID_CREDENTIALS: '邮箱或密码不正确',
  LIMIT_EXCEEDED: '内容超出长度或数量限制',
  RATE_LIMITED: '操作过于频繁，请稍后再试',
  NETWORK_ERROR: '网络异常，请检查连接后重试',
  INTERNAL: '服务器开小差了，请稍后重试',
};

/** 把任意错误转为一句可显示的中文。 */
export function apiErrorMessage(error: unknown): string {
  if (!(error instanceof ApiClientError)) return '操作失败，请稍后重试';

  if (error.code === 'VALIDATION_FAILED' && error.fields) {
    const first = Object.values(error.fields).find(Boolean);
    if (first) return first;
  }
  if (error.code === 'RATE_LIMITED' && error.retryAfterSeconds) {
    return `操作过于频繁，请 ${error.retryAfterSeconds} 秒后重试`;
  }
  if (error.code === 'LIMIT_EXCEEDED' && error.message) return error.message;
  if (
    error.code === 'CATEGORY_NOT_EMPTY' &&
    error.message &&
    error.message !== CODE_MESSAGES[error.code]
  ) {
    return error.message;
  }
  const fallback = CODE_MESSAGES[error.code];
  if (fallback) return fallback;
  return error.message || '操作失败，请稍后重试';
}

export function apiFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiClientError) || !error.fields) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(error.fields)) {
    // zod 路径可能带前缀（如 blocks.0.key），这里只保留首段以便表单定位
    const field = key.split('.')[0] || '_';
    if (!result[field]) result[field] = value;
  }
  return result;
}

export type PromptListParams = {
  workspaceId: string;
  categoryId: string | null;
  q: string;
  sort: PromptSort;
  includeChildren: boolean;
};

/** 组装 GET /api/v1/prompts 的查询串（含分页游标与每页 20）。 */
export function buildPromptListQuery(params: PromptListParams, cursor?: string | null): string {
  const search = new URLSearchParams();
  search.set('workspaceId', params.workspaceId);
  if (params.q) {
    // 搜索为 workspace 全量（PLAN §3.3），不带分类过滤
    search.set('q', params.q);
  } else if (params.categoryId) {
    search.set('categoryId', params.categoryId);
    search.set('includeChildren', params.includeChildren ? 'true' : 'false');
  }
  search.set('sort', params.sort);
  search.set('order', SORT_ORDER[params.sort]);
  search.set('limit', '20');
  if (cursor) search.set('cursor', cursor);
  return search.toString();
}

export function promptListParamsKey(params: PromptListParams): string {
  return buildPromptListQuery(params, null);
}

export function scopeToIncludeChildren(scope: PromptScope): boolean {
  return scope !== 'self';
}
