'use client';

import { Tip } from '@/components/ui/tooltip';

export type ModeSwitchProps = {
  checked: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onToggle?: () => void;
};

/**
 * 编辑模式开关（PLAN §3.4.1）：
 * 轨道 36×20、滑块 16、`role="switch"`；无编辑权限或 archived 模板禁用并提示。
 */
export function ModeSwitch({
  checked,
  disabled = false,
  disabledReason = '只读模板，无法修改固定指令',
  onToggle,
}: ModeSwitchProps) {
  const button = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label="编辑模式"
      aria-keyshortcuts="Meta+E Control+E"
      aria-disabled={disabled}
      className="mode-switch"
      disabled={disabled}
      onClick={onToggle}
    >
      <span className="mode-switch__thumb" />
    </button>
  );

  return (
    <div className="mode-switch-wrap">
      <span className="mode-switch-label">编辑模式</span>
      {disabled ? <Tip label={disabledReason}>{button}</Tip> : button}
    </div>
  );
}
