'use client';

import { useState } from 'react';

/**
 * 编辑模式开关占位（PLAN §3.4.1）。
 * 轨道 36×20、滑块 16、全圆角；M0 仅切换视觉状态，不联动数据。
 */
export function ModeSwitch() {
  const [checked, setChecked] = useState(false);

  return (
    <div className="mode-switch-wrap">
      <span className="mode-switch-label">编辑模式</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label="编辑模式"
        className="mode-switch"
        title="占位开关：M2 接入模板锁定"
        onClick={() => setChecked((value) => !value)}
      >
        <span className="mode-switch__thumb" />
      </button>
    </div>
  );
}
