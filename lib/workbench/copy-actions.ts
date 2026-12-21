/**
 * 客户端「仅复制」/「存档并复制」编排（PLAN §3.5.2 / §3.5.3 / §3.5.4）。
 *
 * 纯依赖注入函数：不直接触碰全局 fetch，便于单测验证——
 * - 仅复制：只校验 + 编译 + 写剪贴板，完全没有网络路径；
 * - 存档并复制：校验 →（编辑态 dirty）先 flush → 写剪贴板（失败仍继续）
 *   → POST /copies；网络失败时写入 outbox；409 / 限制等返回明确结果。
 */

import { LIMITS } from '@/lib/limits';
import { normalize } from '@/lib/prompt/blocks';
import { compile } from '@/lib/prompt/compile';
import { contentHash } from '@/lib/prompt/hash';
import type { BlockContent } from '@/lib/prompt/types';
import type { ClipboardWriteResult } from '@/lib/workbench/clipboard';
import type { CopyResponse, PromptBlock } from '@/lib/workbench/types';

export type ClipboardWriter = (text: string) => Promise<ClipboardWriteResult>;

export type LocalCompileOk = {
  ok: true;
  compiledText: string;
  charCount: number;
  values: Record<string, string>;
};

export type LocalCompileFailure =
  | { ok: false; kind: 'missing'; missing: string[]; message: string }
  | { ok: false; kind: 'limit'; message: string };

export function filterKnownValues(
  blocks: PromptBlock[],
  values: Record<string, string>,
): Record<string, string> {
  const allowed = new Set<string>();
  for (const block of blocks) {
    if (block.type === 'blank') allowed.add(block.key);
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!allowed.has(key)) continue;
    if (typeof value !== 'string' || value.length === 0) continue;
    result[key] = value;
  }
  return result;
}

export function compileLocally(
  blocks: PromptBlock[],
  values: Record<string, string>,
): LocalCompileOk | LocalCompileFailure {
  const content = normalize(blocks as unknown as BlockContent[]);
  const compiled = compile(content, values);
  if (compiled.missing.length > 0) {
    const count = compiled.missing.length;
    return {
      ok: false,
      kind: 'missing',
      missing: compiled.missing,
      message: `还有 ${count} 个必填项未填写`,
    };
  }
  if (compiled.charCount > LIMITS.compiledText) {
    return {
      ok: false,
      kind: 'limit',
      message: `提示词超过 ${LIMITS.compiledText.toLocaleString('en-US')} 字符上限`,
    };
  }
  return {
    ok: true,
    compiledText: compiled.compiledText,
    charCount: compiled.charCount,
    values: filterKnownValues(blocks, values),
  };
}

export type FlushOutcome =
  | { ok: true; rev: number; blocks: PromptBlock[] }
  | {
      ok: false;
      reason: 'conflict' | 'network' | 'limit' | 'validation' | 'unauthorized' | 'error';
      message?: string;
    };

export type PostCopyPayload = {
  rev: number;
  values: Record<string, string>;
  clientContentHash: string;
  source: 'workbench';
  clientRequestId: string;
};

export type PostCopyFailureKind =
  | 'conflict'
  | 'not_found'
  | 'unauthorized'
  | 'rate_limited'
  | 'limit'
  | 'validation'
  | 'network'
  | 'server';

export type PostCopyOutcome =
  | { ok: true; status: 200 | 201; body: CopyResponse }
  | {
      ok: false;
      kind: PostCopyFailureKind;
      message?: string;
      retryAfterSeconds?: number;
    };

export type OutboxPayload = {
  promptId: string;
  rev: number;
  values: Record<string, string>;
  clientContentHash: string;
  clientRequestId: string;
};

export type RunCopyOnlyParams = {
  blocks: PromptBlock[];
  values: Record<string, string>;
  clipboard: ClipboardWriter;
};

export type CopyOnlyResult =
  | { stage: 'missing'; missing: string[]; message: string }
  | { stage: 'limit'; message: string }
  | {
      stage: 'done';
      clipboard: ClipboardWriteResult;
      compiledText: string;
      charCount: number;
    };

export async function runCopyOnly(params: RunCopyOnlyParams): Promise<CopyOnlyResult> {
  const local = compileLocally(params.blocks, params.values);
  if (!local.ok) {
    return local.kind === 'missing'
      ? { stage: 'missing', missing: local.missing, message: local.message }
      : { stage: 'limit', message: local.message };
  }
  const clipboard = await params.clipboard(local.compiledText);
  return {
    stage: 'done',
    clipboard,
    compiledText: local.compiledText,
    charCount: local.charCount,
  };
}

export type RunSaveAndCopyParams = {
  promptId: string;
  rev: number;
  blocks: PromptBlock[];
  values: Record<string, string>;
  editDirty: boolean;
  flush?: () => Promise<FlushOutcome>;
  clipboard: ClipboardWriter;
  postCopy: (payload: PostCopyPayload) => Promise<PostCopyOutcome>;
  enqueueOutbox?: (payload: OutboxPayload) => void;
  createRequestId?: () => string;
};

export type RunSaveAndCopyResult = {
  stage: 'missing' | 'limit' | 'flush_failed' | 'done';
  missing?: string[];
  message?: string;
  /** 剪贴板结果（仅 stage=done 时存在；失败时由调用方展示兜底弹层）。 */
  clipboard?: ClipboardWriteResult;
  compiledText?: string;
  /** 已成功建档/去重计数（200/201）。 */
  saved?: { status: 200 | 201; body: CopyResponse };
  /** 网络失败已写入 outbox。 */
  pending?: boolean;
  failure?: { kind: PostCopyFailureKind | 'flush'; message: string };
  retryAfterSeconds?: number;
  payload?: PostCopyPayload;
};

function defaultFailureMessage(kind: PostCopyFailureKind): string {
  switch (kind) {
    case 'conflict':
      return '模板已在其他标签页更新';
    case 'not_found':
      return '模板不存在或已删除';
    case 'unauthorized':
      return '登录已过期，草稿已保存在本地';
    case 'rate_limited':
      return '操作过于频繁，请稍后再试';
    case 'limit':
      return '内容超出长度或数量限制';
    case 'validation':
      return '请检查填写内容';
    case 'network':
      return '网络异常，已复制，存档待同步';
    default:
      return '服务器开小差了，请稍后重试';
  }
}

let requestCounter = 0;

export function createClientRequestId(): string {
  requestCounter += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `copy-${crypto.randomUUID()}`;
  }
  return `copy-${Date.now().toString(36)}-${requestCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function runSaveAndCopy(params: RunSaveAndCopyParams): Promise<RunSaveAndCopyResult> {
  // 1. 必填校验与本地编译（必填缺失不复制半成品，也不触发保存）
  const local = compileLocally(params.blocks, params.values);
  if (!local.ok) {
    return local.kind === 'missing'
      ? { stage: 'missing', missing: local.missing, message: local.message }
      : { stage: 'limit', message: local.message };
  }

  let rev = params.rev;
  let blocks = params.blocks;
  let compiledText = local.compiledText;

  // 2. 编辑态且有未保存改动：先 flush 保存；失败则中止本次复制
  if (params.editDirty) {
    if (!params.flush) {
      return {
        stage: 'flush_failed',
        failure: { kind: 'flush', message: '模板尚未保存，请稍后重试' },
        message: '模板尚未保存，请稍后重试',
      };
    }
    const flushed = await params.flush();
    if (!flushed.ok) {
      const message = flushed.message ?? '保存失败，请重试';
      return {
        stage: 'flush_failed',
        failure: { kind: 'flush', message },
        message,
      };
    }
    rev = flushed.rev;
    blocks = flushed.blocks;
    const recompiled = compileLocally(blocks, params.values);
    if (!recompiled.ok) {
      return recompiled.kind === 'missing'
        ? { stage: 'missing', missing: recompiled.missing, message: recompiled.message }
        : { stage: 'limit', message: recompiled.message };
    }
    compiledText = recompiled.compiledText;
  }

  // 3. 先写剪贴板（在本函数的用户手势调用栈内，早于网络 POST）；
  //    失败不中止：仍继续建档，由调用方打开手动复制弹层。
  const clipboard = await params.clipboard(compiledText);

  // 4. POST /copies（服务端重算编译与 hash）
  const values = filterKnownValues(blocks, params.values);
  const payload: PostCopyPayload = {
    rev,
    values,
    clientContentHash: contentHash(compiledText),
    source: 'workbench',
    clientRequestId: (params.createRequestId ?? createClientRequestId)(),
  };

  const result = await params.postCopy(payload);

  if (result.ok) {
    return {
      stage: 'done',
      clipboard,
      compiledText,
      saved: { status: result.status, body: result.body },
      payload,
    };
  }

  if (result.kind === 'network') {
    params.enqueueOutbox?.({
      promptId: params.promptId,
      rev,
      values,
      clientContentHash: payload.clientContentHash,
      clientRequestId: payload.clientRequestId,
    });
    return {
      stage: 'done',
      clipboard,
      compiledText,
      pending: true,
      failure: { kind: 'network', message: result.message ?? defaultFailureMessage('network') },
      payload,
    };
  }

  return {
    stage: 'done',
    clipboard,
    compiledText,
    failure: {
      kind: result.kind,
      message: result.message ?? defaultFailureMessage(result.kind),
    },
    retryAfterSeconds: result.retryAfterSeconds,
    payload,
  };
}
