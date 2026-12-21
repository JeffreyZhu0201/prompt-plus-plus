import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { SettingsShell } from '@/components/settings/settings-shell';
import { getSessionUser } from '@/lib/auth/session';
import { listWorkspacesForUser } from '@/lib/services/workspaces';

/** 设置区布局（PLAN §2.1）：继承 `(app)/layout.tsx` 的登录守卫。 */
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const session = await getSessionUser();
  if (!session) redirect('/login');
  const workspaces = await listWorkspacesForUser(session.id);
  const first = workspaces[0] ?? null;

  return (
    <SettingsShell workspaceSlug={first?.slug ?? null} workspaceRole={first?.role ?? null}>
      {children}
    </SettingsShell>
  );
}
