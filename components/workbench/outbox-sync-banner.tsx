'use client';

import { useOutboxSync } from '@/components/workbench/use-outbox-sync';

/**
 * 断网/待同步横幅（PLAN §3.6），由工作台懒加载：
 * - 断网：顶栏下方 32px「网络断开，草稿已保存在本地」；
 * - 恢复网络自动重放 outbox（online 事件 / 20s 定时 / 下次操作）。
 */
export function OutboxSyncBanner({ userId, workspaceId }: { userId: string; workspaceId: string }) {
  const outbox = useOutboxSync({ userId, workspaceId });
  if (outbox.online && outbox.pendingCount === 0) return null;
  return (
    <div className="offline-banner">
      <span role="status" aria-live="polite">
        {!outbox.online ? '网络断开，草稿已保存在本地' : `${outbox.pendingCount} 条存档待同步`}
      </span>
      {outbox.online && outbox.pendingCount > 0 ? (
        <button type="button" className="offline-banner__retry" onClick={outbox.retry}>
          重试
        </button>
      ) : null}
    </div>
  );
}
