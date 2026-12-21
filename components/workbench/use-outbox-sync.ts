'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { pushToast } from '@/components/ui/toast';
import { patchCachedPrompt, versionsQueryOptions } from '@/lib/query/client';
import { queryKeys } from '@/lib/query/keys';
import { postCopyFromOutbox } from '@/lib/workbench/copy-client';
import {
  flushOutbox,
  readOutbox,
  type OutboxEntry,
  type OutboxStorage,
} from '@/lib/workbench/outbox';
import type {
  CopyResponse,
  PromptSummary,
  VersionListResponse,
  VersionSummary,
} from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

function outboxStorage(): OutboxStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Outbox 自动补存档（PLAN §3.6 / §3.5.4）：
 * - 触发：页面挂载、`online` 事件、20s 定时、`pp:outbox-changed`（新条目入队）；
 * - 成功：更新模板 copyCount / 版本列表缓存并失效重取、高亮新版本、toast；
 * - 409 冲突 / 404 / 永久错误：移除条目并提示未建档（文本此前已复制）；
 * - 网络/401/429/5xx：保留条目等待下次重试。
 */
export function useOutboxSync({ userId, workspaceId }: { userId: string; workspaceId: string }) {
  const queryClient = useQueryClient();
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const flushingRef = useRef(false);
  const userIdRef = useRef(userId);
  const workspaceIdRef = useRef(workspaceId);
  userIdRef.current = userId;
  workspaceIdRef.current = workspaceId;

  const refreshCount = useCallback(() => {
    setPendingCount(readOutbox(outboxStorage(), userIdRef.current).length);
  }, []);

  const applySynced = useCallback(
    (entry: OutboxEntry, body: CopyResponse) => {
      const promptId = entry.promptId;
      const patch: Partial<PromptSummary> = {
        copyCount: body.copyCount,
        lastCopiedAt: new Date().toISOString(),
      };
      if (!body.deduped) patch.lastVersionNo = body.version.versionNo;
      patchCachedPrompt(queryClient, workspaceIdRef.current, promptId, patch);
      const versionsKey = versionsQueryOptions(promptId).queryKey;
      if (body.deduped) {
        queryClient.setQueryData<VersionListResponse>(versionsKey, (old) =>
          old
            ? {
                ...old,
                items: old.items.map((item) =>
                  item.id === body.version.id
                    ? { ...item, useCount: (item.useCount ?? 0) + 1 }
                    : item,
                ),
              }
            : old,
        );
      } else {
        const summary: VersionSummary = {
          id: body.version.id,
          templateId: promptId,
          versionNo: body.version.versionNo,
          charCount: body.version.charCount,
          useCount: 0,
          createdAt: body.version.createdAt,
          createdBy: userIdRef.current,
        };
        queryClient.setQueryData<VersionListResponse>(versionsKey, (old) =>
          old
            ? {
                ...old,
                items: [summary, ...old.items.filter((item) => item.id !== summary.id)],
              }
            : old,
        );
        useWorkbenchStore.getState().highlightVersionNow(promptId, summary.id);
      }
      void queryClient.invalidateQueries({ queryKey: versionsKey, exact: true });
      void queryClient.invalidateQueries({ queryKey: queryKeys.prompt(promptId), exact: true });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.promptsRoot(workspaceIdRef.current),
      });
      const message = body.deduped
        ? `已同步存档：与 V${body.dedupeOfVersionNo ?? body.version.versionNo} 内容相同，已记录一次使用`
        : `已同步存档：V${body.version.versionNo}`;
      pushToast(message, 'success');
    },
    [queryClient],
  );

  const runFlush = useCallback(async () => {
    if (flushingRef.current) return;
    const storage = outboxStorage();
    if (!storage) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      refreshCount();
      return;
    }
    const pending = readOutbox(storage, userIdRef.current);
    if (pending.length === 0) {
      setPendingCount(0);
      return;
    }
    flushingRef.current = true;
    try {
      const result = await flushOutbox({
        storage,
        userId: userIdRef.current,
        send: (entry) => postCopyFromOutbox(entry),
      });
      const promptIds = new Set<string>();
      for (const item of result.synced) {
        applySynced(item.entry, item.body);
        promptIds.add(item.entry.promptId);
      }
      for (const item of result.dropped) {
        promptIds.add(item.entry.promptId);
        if (item.reason === 'conflict') {
          pushToast('待同步存档与最新模板冲突，未建档（文本此前已复制）', 'error');
        } else if (item.reason === 'not_found') {
          pushToast('待同步存档的模板已删除，未建档', 'error');
        } else {
          pushToast(item.message ?? '待同步存档无效，未建档', 'error');
        }
      }
      if (promptIds.size > 0) {
        window.dispatchEvent(
          new CustomEvent('pp:outbox-synced', { detail: { promptIds: Array.from(promptIds) } }),
        );
      }
      refreshCount();
    } finally {
      flushingRef.current = false;
    }
  }, [applySynced, refreshCount]);

  useEffect(() => {
    setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    refreshCount();
    const onOnline = () => {
      setOnline(true);
      void runFlush();
    };
    const onOffline = () => setOnline(false);
    const onChanged = () => {
      refreshCount();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('pp:outbox-changed', onChanged);
    void runFlush();
    const timer = window.setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) void runFlush();
    }, 20_000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('pp:outbox-changed', onChanged);
      window.clearInterval(timer);
    };
  }, [refreshCount, runFlush]);

  return { online, pendingCount, retry: () => void runFlush() };
}
