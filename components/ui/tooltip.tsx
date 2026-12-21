'use client';

import type { ReactNode } from 'react';

/**
 * 轻量文字提示：使用原生 title（图标按钮均带 aria-label + title，PLAN §3.7）。
 * 不引入 Radix Tooltip，以控制工作台首屏 JS 预算。
 */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function Tip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="tip-wrap" title={label}>
      {children}
    </span>
  );
}
