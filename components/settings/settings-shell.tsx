import Link from 'next/link';
import type { ReactNode } from 'react';

import { SettingsNav } from '@/components/settings/settings-nav';
import type { Role } from '@/lib/workbench/types';

type SettingsShellProps = {
  workspaceSlug: string | null;
  workspaceRole: Role | null;
  children: ReactNode;
};

/** 设置页外壳：顶栏、左侧导航与 main 地标；沿用纸色 + 1px 线。 */
export function SettingsShell({ workspaceSlug, workspaceRole, children }: SettingsShellProps) {
  const backHref = workspaceSlug ? `/w/${workspaceSlug}` : '/';
  return (
    <div className="settings-shell">
      <header className="settings-topbar">
        <Link href={backHref} className="settings-topbar__brand type-heading">
          Prompt++
        </Link>
        <span className="settings-topbar__crumb type-caption" aria-hidden="true">
          / 设置
        </span>
        <span className="settings-topbar__spacer" />
        <Link href={backHref} className="ghost-btn">
          返回工作台
        </Link>
      </header>
      <div className="settings-layout">
        <SettingsNav workspaceSlug={workspaceSlug} workspaceRole={workspaceRole} />
        <main id="settings-main" className="settings-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
