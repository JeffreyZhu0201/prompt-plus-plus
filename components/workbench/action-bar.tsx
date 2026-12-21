'use client';

/**
 * 第 3 列底部操作条（PLAN §3.5.1 / §7.6）。
 *
 * `[ 仅复制 ]` 线框次按钮（高 40、2px 圆角、最小宽 96）+ `[ 存档并复制 ]`
 * 墨色胶囊主按钮（高 40、999px、最小宽 132）；右对齐、间距 12px。
 * 预览态不渲染本组件（由 VersionPreview 提供「复制此快照文本」）。
 */

export type CopyActionState = 'idle' | 'busy' | 'copied' | 'failed' | 'pending';

const SAVE_LABELS: Record<CopyActionState, string> = {
  idle: '存档并复制',
  busy: '复制中…',
  copied: '已复制',
  failed: '复制失败',
  pending: '存档待同步',
};

const COPY_LABELS: Record<CopyActionState, string> = {
  idle: '仅复制',
  busy: '复制中…',
  copied: '已复制',
  failed: '复制失败',
  pending: '存档待同步',
};

export type ActionBarProps = {
  disabled?: boolean;
  disabledReason?: string;
  copyOnlyState?: CopyActionState;
  saveState?: CopyActionState;
  cooldownSeconds?: number;
  onCopyOnly?: () => void;
  onSaveAndCopy?: () => void;
  announce?: string;
};

export function ActionBar({
  disabled,
  disabledReason,
  copyOnlyState = 'idle',
  saveState = 'idle',
  cooldownSeconds = 0,
  onCopyOnly,
  onSaveAndCopy,
  announce = '',
}: ActionBarProps) {
  const isDisabled = disabled ?? (!onCopyOnly && !onSaveAndCopy);
  const coolingDown = cooldownSeconds > 0;
  const saveDisabled = isDisabled || coolingDown || saveState === 'busy' || saveState === 'pending';
  const copyDisabled = isDisabled || coolingDown || copyOnlyState === 'busy';
  const saveLabel = SAVE_LABELS[saveState];
  const copyLabel = COPY_LABELS[copyOnlyState];

  return (
    <div className="action-bar" role="group" aria-label="复制操作">
      {coolingDown ? (
        <span className="action-bar__cooldown" role="status">
          {cooldownSeconds}s 后重试
        </span>
      ) : null}
      <span
        className="action-bar__tip"
        title={
          isDisabled
            ? (disabledReason ?? '请先选择一个模板')
            : coolingDown
              ? `操作过于频繁，${cooldownSeconds}s 后重试`
              : '仅复制编译后的文本，不建档（⌘/Ctrl+Shift+Enter）'
        }
      >
        <button
          type="button"
          className="btn-line"
          aria-label={copyLabel === '仅复制' ? '仅复制' : copyLabel}
          aria-keyshortcuts="Meta+Shift+Enter Control+Shift+Enter"
          disabled={copyDisabled}
          onClick={onCopyOnly}
        >
          {copyLabel}
        </button>
      </span>
      <span
        className="action-bar__tip"
        title={
          isDisabled
            ? (disabledReason ?? '请先选择一个模板')
            : coolingDown
              ? `操作过于频繁，${cooldownSeconds}s 后重试`
              : '保存模板并建档复制（⌘/Ctrl+Enter）'
        }
      >
        <button
          type="button"
          className="btn-pill btn-pill--action"
          aria-label={saveLabel}
          aria-keyshortcuts="Meta+Enter Control+Enter"
          aria-busy={saveState === 'busy'}
          disabled={saveDisabled}
          onClick={onSaveAndCopy}
        >
          {saveState === 'busy' ? <span className="btn-spinner" aria-hidden="true" /> : null}
          {saveLabel}
        </button>
      </span>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}
