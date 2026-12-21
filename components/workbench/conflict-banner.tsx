'use client';

/**
 * 409 版本冲突横幅（PLAN §3.4.3 / §3.8）：
 * 三条明确路径：载入最新（丢弃本地）/ 另存为副本（保留本地）/ 放弃本地改动。
 * 不自动合并模板文本。
 */

export type ConflictBannerProps = {
  busy?: 'load' | 'duplicate' | null;
  message?: string;
  onLoadLatest: () => void;
  onDuplicate: () => void;
  onDiscard: () => void;
};

export function ConflictBanner({
  busy = null,
  message = '模板已在其他标签页更新，不会自动覆盖。',
  onLoadLatest,
  onDuplicate,
  onDiscard,
}: ConflictBannerProps) {
  return (
    <div className="conflict-banner" role="alert">
      <div className="conflict-banner__text">
        <strong className="conflict-banner__title">版本冲突</strong>
        <span>{message}</span>
      </div>
      <div className="conflict-banner__actions">
        <button
          type="button"
          className="btn-line btn-line--sm"
          disabled={busy !== null}
          onClick={onLoadLatest}
        >
          {busy === 'load' ? '载入中…' : '载入最新（丢弃本地）'}
        </button>
        <button
          type="button"
          className="btn-line btn-line--sm"
          disabled={busy !== null}
          onClick={onDuplicate}
        >
          {busy === 'duplicate' ? '另存中…' : '另存为副本（保留本地）'}
        </button>
        <button type="button" className="ghost-btn" disabled={busy !== null} onClick={onDiscard}>
          放弃本地改动
        </button>
      </div>
    </div>
  );
}
