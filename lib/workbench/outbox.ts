/**
 * 存档 outbox（PLAN §3.5.4 / §3.6）：
 *
 * 「存档并复制」请求因断网/超时失败时，文本已经复制；将存档请求写入
 * localStorage（`pp:outbox:{userId}`），恢复网络（online 事件 / 定时 / 下次操作）
 * 自动重放。条目携带 `clientRequestId`，服务端 CopyEvent 以
 * (templateId, clientRequestId) 幂等去重，重复提交不会重复计数或建版本。
 *
 * 仅「存档并复制」写入 outbox；「仅复制」永远不写。
 */

import type { CopyResponse } from '@/lib/workbench/types';

export type OutboxEntry = {
  id: string;
  promptId: string;
  workspaceId?: string;
  rev: number;
  values: Record<string, string>;
  clientContentHash: string;
  clientRequestId: string;
  createdAt: number;
  attempts: number;
};

export type OutboxStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function outboxStorageKey(userId: string): string {
  return `pp:outbox:${userId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeEntry(raw: unknown): OutboxEntry | null {
  if (!isRecord(raw)) return null;
  const {
    id,
    promptId,
    workspaceId,
    rev,
    values,
    clientContentHash,
    clientRequestId,
    createdAt,
    attempts,
  } = raw;
  if (typeof id !== 'string' || !id) return null;
  if (typeof promptId !== 'string' || !promptId) return null;
  if (typeof rev !== 'number' || !Number.isFinite(rev)) return null;
  if (typeof clientRequestId !== 'string' || !clientRequestId) return null;
  if (!isRecord(values)) return null;
  const cleanValues: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'string') cleanValues[key] = value;
  }
  return {
    id,
    promptId,
    ...(typeof workspaceId === 'string' ? { workspaceId } : {}),
    rev,
    values: cleanValues,
    clientContentHash: typeof clientContentHash === 'string' ? clientContentHash : '',
    clientRequestId,
    createdAt: typeof createdAt === 'number' ? createdAt : Date.now(),
    attempts: typeof attempts === 'number' ? attempts : 0,
  };
}

export function readOutbox(
  storage: OutboxStorage | undefined | null,
  userId: string,
): OutboxEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(outboxStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeEntry)
      .filter((entry): entry is OutboxEntry => entry !== null)
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export function writeOutbox(
  storage: OutboxStorage | undefined | null,
  userId: string,
  entries: OutboxEntry[],
): void {
  if (!storage) return;
  try {
    if (entries.length === 0) storage.removeItem(outboxStorageKey(userId));
    else storage.setItem(outboxStorageKey(userId), JSON.stringify(entries));
  } catch {
    // 隐私模式/配额：仅本次会话内存保留，不阻塞复制
  }
}

export function enqueueOutboxEntry(
  storage: OutboxStorage | undefined | null,
  userId: string,
  input: {
    id?: string;
    promptId: string;
    workspaceId?: string;
    rev: number;
    values: Record<string, string>;
    clientContentHash: string;
    clientRequestId: string;
    now?: number;
  },
): OutboxEntry[] {
  const entries = readOutbox(storage, userId);
  if (entries.some((entry) => entry.clientRequestId === input.clientRequestId)) {
    return entries;
  }
  const entry: OutboxEntry = {
    id: input.id ?? input.clientRequestId,
    promptId: input.promptId,
    ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    rev: input.rev,
    values: input.values,
    clientContentHash: input.clientContentHash,
    clientRequestId: input.clientRequestId,
    createdAt: input.now ?? Date.now(),
    attempts: 0,
  };
  const next = [...entries, entry];
  writeOutbox(storage, userId, next);
  return next;
}

export function removeOutboxEntry(
  storage: OutboxStorage | undefined | null,
  userId: string,
  entryId: string,
): OutboxEntry[] {
  const next = readOutbox(storage, userId).filter((entry) => entry.id !== entryId);
  writeOutbox(storage, userId, next);
  return next;
}

export type OutboxSendResult =
  | { kind: 'created'; status: 201; body: CopyResponse }
  | { kind: 'deduped'; status: 200; body: CopyResponse }
  | { kind: 'conflict' }
  | { kind: 'not_found' }
  | { kind: 'unauthorized' }
  | { kind: 'permanent'; message?: string }
  | { kind: 'rate_limited'; retryAfterSeconds?: number }
  | { kind: 'network' }
  | { kind: 'server' };

export type OutboxSyncedItem = {
  entry: OutboxEntry;
  status: 200 | 201;
  body: CopyResponse;
};

export type OutboxDroppedItem = {
  entry: OutboxEntry;
  reason: 'conflict' | 'not_found' | 'permanent';
  message?: string;
};

export type OutboxFlushResult = {
  synced: OutboxSyncedItem[];
  dropped: OutboxDroppedItem[];
  remaining: OutboxEntry[];
};

/**
 * 顺序重放 outbox 条目：
 * - created/deduped → 成功移除；
 * - conflict/not_found/permanent(400/403/413) → 无法自动恢复，移除并上报；
 * - network/unauthorized/rate_limited/server → 保留并停止本轮（避免风暴）。
 */
export async function flushOutbox(params: {
  storage: OutboxStorage | undefined | null;
  userId: string;
  send: (entry: OutboxEntry) => Promise<OutboxSendResult>;
  maxEntries?: number;
}): Promise<OutboxFlushResult> {
  const { storage, userId, send } = params;
  const maxEntries = params.maxEntries ?? 10;
  let entries = readOutbox(storage, userId);
  const synced: OutboxSyncedItem[] = [];
  const dropped: OutboxDroppedItem[] = [];

  for (const entry of entries.slice(0, maxEntries)) {
    const result = await send(entry);
    switch (result.kind) {
      case 'created':
      case 'deduped': {
        entries = removeOutboxEntry(storage, userId, entry.id);
        synced.push({
          entry,
          status: result.status,
          body: result.body,
        });
        break;
      }
      case 'conflict':
      case 'not_found':
      case 'permanent': {
        entries = removeOutboxEntry(storage, userId, entry.id);
        dropped.push({
          entry,
          reason: result.kind,
          ...('message' in result && result.message ? { message: result.message } : {}),
        });
        break;
      }
      default: {
        // 保留条目并累加尝试次数后停止本轮
        const nextEntries = entries.map((item) =>
          item.id === entry.id ? { ...item, attempts: item.attempts + 1 } : item,
        );
        writeOutbox(storage, userId, nextEntries);
        return { synced, dropped, remaining: nextEntries };
      }
    }
  }

  return { synced, dropped, remaining: entries };
}
