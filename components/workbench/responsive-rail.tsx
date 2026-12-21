'use client';

import { FileText, FolderTree } from 'lucide-react';

import { cn } from '@/lib/utils/cn';
import { useWorkbenchStore } from '@/stores/workbench-store';

/**
 * 768–1023 的 64px 图标轨（PLAN §7.9）：第 1/2 列合并为图标按钮，
 * 点击在浮层中打开分类树或模板列表；桌面档位由 CSS 隐藏。
 */
export function ResponsiveRail() {
  const mobilePanel = useWorkbenchStore((state) => state.mobilePanel);
  const setMobilePanel = useWorkbenchStore((state) => state.setMobilePanel);

  return (
    <nav className="workbench__rail" aria-label="分类与模板导航">
      <button
        type="button"
        className={cn('rail-btn', mobilePanel === 'categories' && 'rail-btn--active')}
        aria-pressed={mobilePanel === 'categories'}
        aria-label="打开分类"
        title="分类"
        onClick={() => setMobilePanel(mobilePanel === 'categories' ? null : 'categories')}
      >
        <FolderTree size={18} strokeWidth={1.5} aria-hidden="true" />
        <span className="rail-btn__label">分类</span>
      </button>
      <button
        type="button"
        className={cn('rail-btn', mobilePanel === 'templates' && 'rail-btn--active')}
        aria-pressed={mobilePanel === 'templates'}
        aria-label="打开模板列表"
        title="模板"
        onClick={() => setMobilePanel(mobilePanel === 'templates' ? null : 'templates')}
      >
        <FileText size={18} strokeWidth={1.5} aria-hidden="true" />
        <span className="rail-btn__label">模板</span>
      </button>
    </nav>
  );
}
