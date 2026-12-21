import type { ReactNode } from 'react';

import { cn } from '@/lib/utils/cn';

/** 列内空状态 / 骨架 / 错误面板（PLAN §3.6、§7.6）。 */

export function EmptyState({
  message,
  hint,
  children,
  className,
}: {
  message: string;
  hint?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('empty-state', className)}>
      <p className="empty-state__message">{message}</p>
      {hint ? <p className="empty-state__hint">{hint}</p> : null}
      {children ? <div className="empty-state__actions">{children}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span className={cn('skeleton', className)} aria-hidden="true" />;
}

export function SkeletonRows({
  count,
  rowClassName,
  label = '正在加载',
}: {
  count: number;
  rowClassName?: string;
  label?: string;
}) {
  return (
    <div className={cn('skeleton-rows', rowClassName)} role="status" aria-label={label}>
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className="skeleton-row">
          <Skeleton className="skeleton-row__line skeleton-row__line--title" />
          {rowClassName === 'skeleton-rows--version' ? (
            <Skeleton className="skeleton-row__line skeleton-row__line--meta" />
          ) : null}
        </span>
      ))}
    </div>
  );
}

export function ErrorPanel({
  title,
  message,
  onRetry,
  retryLabel = '重试',
}: {
  title: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="error-panel" role="alert">
      <p className="error-panel__title">{title}</p>
      {message ? <p className="error-panel__message">{message}</p> : null}
      {onRetry ? (
        <button type="button" className="btn-line btn-line--sm" onClick={onRetry}>
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}

export function InlineError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="inline-error" role="alert">
      <span className="inline-error__text">{message}</span>
      {onRetry ? (
        <button type="button" className="link-btn" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  );
}
