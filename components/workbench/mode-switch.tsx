'use client';

import { Tip } from '@/components/ui/tooltip';

/**
 * 编辑模式开关（PLAN §3.4.1）。
 * M2 只保留占位外观：固定为关闭且禁用，M3 接入模板锁状态机与 CodeMirror 编辑器。
 */
export function ModeSwitch() {
  return (
    <div className="mode-switch-wrap">
      <span className="mode-switch-label">编辑模式</span>
      <Tip label="编辑模式将在 M3 提供">
        <span className="mode-switch-tip">
          <button
            type="button"
            role="switch"
            aria-checked={false}
            aria-disabled="true"
            aria-label="编辑模式（M3 提供）"
            className="mode-switch"
            disabled
          >
            <span className="mode-switch__thumb" />
          </button>
        </span>
      </Tip>
    </div>
  );
}
