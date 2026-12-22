import { describe, expect, it, vi } from 'vitest';

import {
  compileLocally,
  filterKnownValues,
  runCopyOnly,
  runSaveAndCopy,
  type ClipboardWriter,
  type PostCopyOutcome,
  type PostCopyPayload,
  type RunSaveAndCopyParams,
} from '@/lib/workbench/copy-actions';
import { contentHash } from '@/lib/prompt/hash';
import { LIMITS } from '@/lib/limits';
import type { CopyResponse, PromptBlock } from '@/lib/workbench/types';

const blocks: PromptBlock[] = [
  { id: 't1', type: 'text', text: '请为 ' },
  { id: 'b1', type: 'blank', key: 'product', label: '产品名称', input: 'short', required: true },
  { id: 't2', type: 'text', text: ' 写一段介绍，语气 ' },
  { id: 'b2', type: 'blank', key: 'tone', label: '语气', input: 'short', required: false },
  { id: 't3', type: 'text', text: '。' },
];

function okClipboard(calls: string[] = []): ClipboardWriter {
  return async (text) => {
    calls.push(`clipboard:${text}`);
    return { ok: true };
  };
}

function copyResponse(deduped: boolean, versionNo = 1): CopyResponse {
  return {
    deduped,
    copyCount: 1,
    copyId: 'copy1',
    version: {
      id: 'ver1',
      versionNo,
      createdAt: '2026-12-20T08:00:00.000Z',
      charCount: 12,
    },
    charCount: 12,
    softLimitReached: false,
    ...(deduped ? { dedupeOfVersionNo: versionNo } : {}),
  };
}

function baseParams(overrides: Partial<RunSaveAndCopyParams> = {}): RunSaveAndCopyParams {
  return {
    promptId: 'p1',
    rev: 3,
    blocks,
    values: { product: '咖啡', tone: '克制', orphan: '忽略' },
    editDirty: false,
    clipboard: okClipboard(),
    postCopy: vi.fn(async () => ({
      ok: true as const,
      status: 201 as const,
      body: copyResponse(false),
    })),
    createRequestId: () => 'req-fixed',
    ...overrides,
  };
}

describe('local compile helpers', () => {
  it('compiles blocks and filters unknown/empty values', () => {
    const result = compileLocally(blocks, { product: '咖啡', tone: '', orphan: 'x' });
    expect(result).toMatchObject({
      ok: true,
      compiledText: '请为 咖啡 写一段介绍，语气 。',
      charCount: Array.from('请为 咖啡 写一段介绍，语气 。').length,
    });
    if (result.ok) {
      expect(result.values).toEqual({ product: '咖啡' });
    }
    expect(filterKnownValues(blocks, { product: 'a', unknown: 'b' })).toEqual({ product: 'a' });
  });

  it('2026-12-22：required 不再阻断编译（缺失输出空串），仍校验编译长度上限', () => {
    const empty = compileLocally(blocks, {});
    expect(empty).toMatchObject({
      ok: true,
      compiledText: '请为  写一段介绍，语气 。',
    });

    const hugeBlocks: PromptBlock[] = [
      { id: 'b', type: 'blank', key: 'big', label: '大', input: 'long', required: true },
    ];
    const tooLong = compileLocally(hugeBlocks, { big: 'x'.repeat(LIMITS.compiledText + 1) });
    expect(tooLong).toMatchObject({ ok: false, kind: 'limit' });
  });
});

describe('runCopyOnly（仅复制，全程本地）', () => {
  it('copies compiled text without any network / save / outbox', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const clipboard = vi.fn(okClipboard());
    const result = await runCopyOnly({
      blocks,
      values: { product: '咖啡', tone: '克制' },
      clipboard,
    });
    expect(result).toMatchObject({
      stage: 'done',
      clipboard: { ok: true },
      compiledText: '请为 咖啡 写一段介绍，语气 克制。',
    });
    expect(clipboard).toHaveBeenCalledWith('请为 咖啡 写一段介绍，语气 克制。');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('unfilled blanks compile to empty text and still copy (no required gate)', async () => {
    const clipboard = vi.fn(okClipboard());
    const result = await runCopyOnly({ blocks, values: {}, clipboard });
    expect(result).toMatchObject({
      stage: 'done',
      compiledText: '请为  写一段介绍，语气 。',
    });
    expect(clipboard).toHaveBeenCalledWith('请为  写一段介绍，语气 。');
  });

  it('returns manual fallback data when clipboard is denied', async () => {
    const result = await runCopyOnly({
      blocks,
      values: { product: '咖啡' },
      clipboard: async () => ({ ok: false, reason: 'denied' }),
    });
    expect(result).toMatchObject({
      stage: 'done',
      clipboard: { ok: false, reason: 'denied' },
      compiledText: '请为 咖啡 写一段介绍，语气 。',
    });
  });

  it('aborts on compiled length limit', async () => {
    const clipboard = vi.fn(okClipboard());
    const result = await runCopyOnly({
      blocks: [{ id: 'b', type: 'blank', key: 'big', label: '大', input: 'long', required: true }],
      values: { big: 'x'.repeat(LIMITS.compiledText + 1) },
      clipboard,
    });
    expect(result.stage).toBe('limit');
    expect(clipboard).not.toHaveBeenCalled();
  });
});

describe('runSaveAndCopy（存档并复制）', () => {
  it('unfilled blanks are allowed: flush → clipboard → POST in order', async () => {
    const events: string[] = [];
    const flush = vi.fn(async () => {
      events.push('flush');
      return { ok: true as const, rev: 4, blocks };
    });
    const postCopy = vi.fn(async (payload: PostCopyPayload) => {
      events.push(`post:${JSON.stringify(payload.values)}`);
      return { ok: true as const, status: 201 as const, body: copyResponse(false) };
    });
    const result = await runSaveAndCopy(
      baseParams({
        values: {},
        editDirty: true,
        flush,
        clipboard: okClipboard(events),
        postCopy,
      }),
    );
    expect(result).toMatchObject({
      stage: 'done',
      compiledText: '请为  写一段介绍，语气 。',
    });
    expect(events).toEqual(['flush', 'clipboard:请为  写一段介绍，语气 。', 'post:{}']);
  });

  it('clean fill mode: clipboard write happens before POST, payload canonical', async () => {
    const events: string[] = [];
    const postCopy = vi.fn(async (payload: PostCopyPayload): Promise<PostCopyOutcome> => {
      events.push('post');
      expect(payload).toMatchObject({
        rev: 3,
        values: { product: '咖啡', tone: '克制' },
        source: 'workbench',
        clientRequestId: 'req-fixed',
      });
      expect(payload.clientContentHash).toBe(contentHash('请为 咖啡 写一段介绍，语气 克制。'));
      return { ok: true, status: 201, body: copyResponse(false) };
    });
    const result = await runSaveAndCopy(
      baseParams({
        clipboard: okClipboard(events),
        postCopy,
        enqueueOutbox: vi.fn(),
      }),
    );
    expect(events).toEqual(['clipboard:请为 咖啡 写一段介绍，语气 克制。', 'post']);
    expect(result).toMatchObject({
      stage: 'done',
      clipboard: { ok: true },
      saved: { status: 201 },
    });
  });

  it('edit dirty flushes first, uses new rev + blocks from flush', async () => {
    const events: string[] = [];
    const newBlocks: PromptBlock[] = [
      { id: 't1', type: 'text', text: '新模板 ' },
      {
        id: 'b1',
        type: 'blank',
        key: 'product',
        label: '产品名称',
        input: 'short',
        required: true,
      },
    ];
    const flush = vi.fn(async () => {
      events.push('flush');
      return { ok: true as const, rev: 7, blocks: newBlocks };
    });
    const postCopy = vi.fn(async (payload: PostCopyPayload): Promise<PostCopyOutcome> => {
      events.push('post');
      expect(payload.rev).toBe(7);
      expect(payload.values).toEqual({ product: '咖啡' });
      return { ok: true, status: 201, body: copyResponse(false) };
    });
    const result = await runSaveAndCopy(
      baseParams({
        editDirty: true,
        flush,
        clipboard: okClipboard(events),
        postCopy,
      }),
    );
    expect(events).toEqual(['flush', 'clipboard:新模板 咖啡', 'post']);
    expect(result.saved?.body.copyId).toBe('copy1');
  });

  it('flush failure aborts before clipboard and POST', async () => {
    const events: string[] = [];
    const postCopy = vi.fn();
    const result = await runSaveAndCopy(
      baseParams({
        editDirty: true,
        flush: async () => {
          events.push('flush');
          return { ok: false, reason: 'network', message: '网络异常，保存失败' };
        },
        clipboard: okClipboard(events),
        postCopy,
      }),
    );
    expect(result).toMatchObject({
      stage: 'flush_failed',
      failure: { kind: 'flush', message: '网络异常，保存失败' },
    });
    expect(events).toEqual(['flush']);
    expect(postCopy).not.toHaveBeenCalled();
  });

  it('clipboard denial still archives and reports manual fallback', async () => {
    const postCopy = vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      body: copyResponse(true),
    }));
    const result = await runSaveAndCopy(
      baseParams({
        clipboard: async () => ({ ok: false, reason: 'insecure' }),
        postCopy,
      }),
    );
    expect(result).toMatchObject({
      stage: 'done',
      clipboard: { ok: false, reason: 'insecure' },
      saved: { status: 200, body: { deduped: true } },
      compiledText: '请为 咖啡 写一段介绍，语气 克制。',
    });
    expect(postCopy).toHaveBeenCalledTimes(1);
  });

  it('network failure enqueues outbox with idempotency key', async () => {
    const enqueueOutbox = vi.fn();
    const postCopy = vi.fn(async (): Promise<PostCopyOutcome> => ({
      ok: false,
      kind: 'network',
      message: '网络异常，请检查连接后重试',
    }));
    const result = await runSaveAndCopy(baseParams({ postCopy, enqueueOutbox }));
    expect(result).toMatchObject({
      stage: 'done',
      pending: true,
      clipboard: { ok: true },
      failure: { kind: 'network' },
    });
    expect(enqueueOutbox).toHaveBeenCalledWith({
      promptId: 'p1',
      rev: 3,
      values: { product: '咖啡', tone: '克制' },
      clientContentHash: contentHash('请为 咖啡 写一段介绍，语气 克制。'),
      clientRequestId: 'req-fixed',
    });
  });

  it('surfaces conflict / rate limit failures after copying', async () => {
    const conflict = await runSaveAndCopy(
      baseParams({
        postCopy: async () => ({ ok: false, kind: 'conflict', message: '模板已在其他标签页更新' }),
      }),
    );
    expect(conflict).toMatchObject({
      stage: 'done',
      clipboard: { ok: true },
      failure: { kind: 'conflict', message: '模板已在其他标签页更新' },
    });
    expect(conflict.saved).toBeUndefined();

    const limited = await runSaveAndCopy(
      baseParams({
        postCopy: async () => ({
          ok: false,
          kind: 'rate_limited',
          message: '操作过于频繁',
          retryAfterSeconds: 12,
        }),
      }),
    );
    expect(limited).toMatchObject({
      stage: 'done',
      failure: { kind: 'rate_limited' },
      retryAfterSeconds: 12,
    });
  });
});
