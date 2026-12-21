import { describe, expect, it, vi } from 'vitest';

import { clipboardFailureMessage, writeClipboardText } from '@/lib/workbench/clipboard';
import {
  enqueueOutboxEntry,
  flushOutbox,
  outboxStorageKey,
  readOutbox,
  removeOutboxEntry,
  type OutboxEntry,
  type OutboxSendResult,
  type OutboxStorage,
} from '@/lib/workbench/outbox';
import type { CopyResponse } from '@/lib/workbench/types';

function memoryStorage(): OutboxStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function copyBody(deduped = false, versionNo = 1): CopyResponse {
  return {
    deduped,
    copyCount: 1,
    copyId: 'c1',
    version: { id: 'v1', versionNo, createdAt: '2026-12-20T08:00:00.000Z', charCount: 10 },
    charCount: 10,
    softLimitReached: false,
    ...(deduped ? { dedupeOfVersionNo: versionNo } : {}),
  };
}

describe('writeClipboardText (PLAN §3.5.4)', () => {
  it('uses Clipboard API when secure and available', async () => {
    const writeText = vi.fn(async () => undefined);
    await expect(
      writeClipboardText('hello', { isSecureContext: true, clipboard: { writeText } }),
    ).resolves.toEqual({ ok: true });
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('skips API in insecure context', async () => {
    const writeText = vi.fn();
    await expect(
      writeClipboardText('hello', { isSecureContext: false, clipboard: { writeText } }),
    ).resolves.toEqual({ ok: false, reason: 'insecure' });
    expect(writeText).not.toHaveBeenCalled();
    expect(clipboardFailureMessage('insecure')).toContain('非 HTTPS');
  });

  it('reports unavailable when API missing', async () => {
    await expect(writeClipboardText('hello', { isSecureContext: true })).resolves.toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('maps NotAllowedError / SecurityError to denied', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    await expect(
      writeClipboardText('hello', {
        isSecureContext: true,
        clipboard: { writeText: async () => Promise.reject(denied) },
      }),
    ).resolves.toEqual({ ok: false, reason: 'denied' });
    expect(clipboardFailureMessage('denied')).toContain('拒绝');
  });
});

describe('outbox storage (PLAN §3.5.4)', () => {
  it('enqueues, persists, dedupes by clientRequestId and removes', () => {
    const storage = memoryStorage();
    const entry = {
      promptId: 'p1',
      workspaceId: 'w1',
      rev: 2,
      values: { a: '1' },
      clientContentHash: 'h',
      clientRequestId: 'req1',
    };
    enqueueOutboxEntry(storage, 'u1', entry);
    enqueueOutboxEntry(storage, 'u2', entry);
    expect(readOutbox(storage, 'u1')).toHaveLength(1);
    expect(readOutbox(storage, 'u2')).toHaveLength(1);
    expect(storage.data.has(outboxStorageKey('u1'))).toBe(true);

    // 同一 clientRequestId 重复入队不重复
    enqueueOutboxEntry(storage, 'u1', entry);
    expect(readOutbox(storage, 'u1')).toHaveLength(1);

    const entries = removeOutboxEntry(storage, 'u1', 'req1');
    expect(entries).toEqual([]);
    expect(storage.data.has(outboxStorageKey('u1'))).toBe(false);
  });

  it('tolerates corrupt storage and invalid entries', () => {
    const storage = memoryStorage();
    storage.setItem(outboxStorageKey('u1'), '{bad json');
    expect(readOutbox(storage, 'u1')).toEqual([]);
    storage.setItem(
      outboxStorageKey('u1'),
      JSON.stringify([{ id: 'x', promptId: 'p', rev: 'bad' }, { nope: true }]),
    );
    expect(readOutbox(storage, 'u1')).toEqual([]);
  });

  it('flush removes synced entries, drops conflicts/permanent, keeps transient failures', async () => {
    const storage = memoryStorage();
    for (const id of ['ok-new', 'ok-dedup', 'conflict', 'gone', 'bad', 'offline']) {
      enqueueOutboxEntry(storage, 'u1', {
        id,
        promptId: `p-${id}`,
        rev: 1,
        values: { a: '1' },
        clientContentHash: 'h',
        clientRequestId: id,
        now: 100,
      });
    }
    const result = await flushOutbox({
      storage,
      userId: 'u1',
      send: async (entry): Promise<OutboxSendResult> => {
        switch (entry.id) {
          case 'ok-new':
            return { kind: 'created', status: 201, body: copyBody(false) };
          case 'ok-dedup':
            return { kind: 'deduped', status: 200, body: copyBody(true) };
          case 'conflict':
            return { kind: 'conflict' };
          case 'gone':
            return { kind: 'not_found' };
          case 'bad':
            return { kind: 'permanent', message: '超限' };
          default:
            return { kind: 'network' };
        }
      },
    });
    expect(result.synced.map((item) => item.entry.id)).toEqual(['ok-new', 'ok-dedup']);
    expect(result.dropped.map((item) => [item.entry.id, item.reason])).toEqual([
      ['conflict', 'conflict'],
      ['gone', 'not_found'],
      ['bad', 'permanent'],
    ]);
    expect(result.remaining).toHaveLength(1);
    expect(result.remaining[0]).toMatchObject({ id: 'offline', attempts: 1 });
    expect(readOutbox(storage, 'u1').map((entry) => entry.id)).toEqual(['offline']);

    const second = await flushOutbox({
      storage,
      userId: 'u1',
      send: async (): Promise<OutboxSendResult> => ({
        kind: 'created',
        status: 201,
        body: copyBody(false),
      }),
    });
    expect(second.remaining).toEqual([]);
    expect(readOutbox(storage, 'u1')).toEqual([]);
  });

  it('stops the round on transient failure (does not hammer remaining entries)', async () => {
    const storage = memoryStorage();
    const ids = ['a', 'b', 'c'];
    ids.forEach((id, index) =>
      enqueueOutboxEntry(storage, 'u1', {
        id,
        promptId: `p-${id}`,
        rev: 1,
        values: {},
        clientContentHash: 'h',
        clientRequestId: id,
        now: index,
      }),
    );
    const send = vi.fn(async (entry: OutboxEntry): Promise<OutboxSendResult> => {
      expect(entry.id).toBe('a');
      return { kind: 'network' };
    });
    const result = await flushOutbox({ storage, userId: 'u1', send });
    expect(send).toHaveBeenCalledTimes(1);
    expect(result.remaining).toHaveLength(3);
    expect(result.remaining[0].attempts).toBe(1);
    expect(result.remaining[1].attempts).toBe(0);
  });
});
