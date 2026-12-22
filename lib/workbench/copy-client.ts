'use client';

import { ApiClientError, apiFetch, apiErrorMessage } from '@/lib/api/client';
import type { PostCopyOutcome, PostCopyPayload } from '@/lib/workbench/copy-actions';
import type { OutboxEntry, OutboxSendResult } from '@/lib/workbench/outbox';
import type { CopyResponse, PromptDetail, VersionDetail } from '@/lib/workbench/types';

/**
 * 客户端写请求适配（M3）：统一把 ApiClientError / 网络错误映射为编排层结果。
 * 超时 8s（PLAN §3.5.4）。仅「存档并复制」/保存/删除版本/另存副本走这里。
 */

export const COPY_TIMEOUT_MS = 8000;

function createAbortSignal(timeoutMs: number): { signal: AbortSignal; cancel: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, cancel: () => clearTimeout(timer) };
}

export async function postCopyRemote(
  promptId: string,
  payload: PostCopyPayload,
): Promise<PostCopyOutcome> {
  const { signal, cancel } = createAbortSignal(COPY_TIMEOUT_MS);
  try {
    const body = await apiFetch<CopyResponse>(
      `/api/v1/prompts/${encodeURIComponent(promptId)}/copies`,
      { method: 'POST', body: JSON.stringify(payload), signal },
    );
    return { ok: true, status: body.deduped ? 200 : 201, body };
  } catch (error) {
    if (error instanceof ApiClientError) {
      if (error.status === 0 || error.code === 'NETWORK_ERROR') {
        return { ok: false, kind: 'network', message: error.message };
      }
      if (error.status === 409 || error.code === 'REV_CONFLICT') {
        return { ok: false, kind: 'conflict', message: apiErrorMessage(error) };
      }
      if (error.status === 404)
        return { ok: false, kind: 'not_found', message: apiErrorMessage(error) };
      if (error.status === 401)
        return { ok: false, kind: 'unauthorized', message: apiErrorMessage(error) };
      if (error.status === 429) {
        return {
          ok: false,
          kind: 'rate_limited',
          message: apiErrorMessage(error),
          ...(error.retryAfterSeconds ? { retryAfterSeconds: error.retryAfterSeconds } : {}),
        };
      }
      if (error.status === 413)
        return { ok: false, kind: 'limit', message: apiErrorMessage(error) };
      if (error.status === 400)
        return { ok: false, kind: 'validation', message: apiErrorMessage(error) };
      return { ok: false, kind: 'server', message: apiErrorMessage(error) };
    }
    return { ok: false, kind: 'server', message: '服务器开小差了，请稍后重试' };
  } finally {
    cancel();
  }
}

/** outbox 重放适配。 */
export async function postCopyFromOutbox(entry: OutboxEntry): Promise<OutboxSendResult> {
  const outcome = await postCopyRemote(entry.promptId, {
    rev: entry.rev,
    values: entry.values,
    clientContentHash: entry.clientContentHash,
    source: 'workbench',
    clientRequestId: entry.clientRequestId,
  });
  if (outcome.ok) {
    return outcome.body.deduped
      ? { kind: 'deduped', status: 200, body: outcome.body }
      : { kind: 'created', status: 201, body: outcome.body };
  }
  switch (outcome.kind) {
    case 'conflict':
      return { kind: 'conflict' };
    case 'not_found':
      return { kind: 'not_found' };
    case 'unauthorized':
      return { kind: 'unauthorized' };
    case 'rate_limited':
      return { kind: 'rate_limited' };
    case 'network':
      return { kind: 'network' };
    case 'limit':
    case 'validation':
      return { kind: 'permanent', message: outcome.message };
    default:
      return { kind: 'server' };
  }
}

export async function patchPromptRemote(
  promptId: string,
  body: {
    rev: number;
    blocks?: unknown;
    rawTemplate?: string;
    title?: string;
    description?: string;
  },
): Promise<PromptDetail> {
  const payload = await apiFetch<{ prompt: PromptDetail }>(
    `/api/v1/prompts/${encodeURIComponent(promptId)}`,
    { method: 'PATCH', body: JSON.stringify(body) },
  );
  return payload.prompt;
}

export async function deleteVersionRemote(promptId: string, versionId: string): Promise<void> {
  await apiFetch<void>(
    `/api/v1/prompts/${encodeURIComponent(promptId)}/versions/${encodeURIComponent(versionId)}`,
    { method: 'DELETE' },
  );
}

export async function duplicatePromptRemote(
  promptId: string,
  body: { title?: string; rawTemplate?: string; blocks?: unknown },
): Promise<PromptDetail> {
  const payload = await apiFetch<{ prompt: PromptDetail }>(
    `/api/v1/prompts/${encodeURIComponent(promptId)}/duplicate`,
    { method: 'POST', body: JSON.stringify(body) },
  );
  return payload.prompt;
}

export async function patchVersionRemote(
  promptId: string,
  versionId: string,
  body: { rev: number; blocks: unknown; values: Record<string, string> },
): Promise<VersionDetail> {
  const payload = await apiFetch<{ version: VersionDetail }>(
    `/api/v1/prompts/${encodeURIComponent(promptId)}/versions/${encodeURIComponent(versionId)}`,
    { method: 'PATCH', body: JSON.stringify(body) },
  );
  return payload.version;
}

export async function fetchVersionDetailRemote(
  promptId: string,
  versionId: string,
): Promise<VersionDetail> {
  const payload = await apiFetch<{ version: VersionDetail }>(
    `/api/v1/prompts/${encodeURIComponent(promptId)}/versions/${encodeURIComponent(versionId)}`,
  );
  return payload.version;
}
