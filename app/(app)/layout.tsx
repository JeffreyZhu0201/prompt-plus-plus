import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { Providers } from '@/components/providers';
import { getSessionUser } from '@/lib/auth/session';

/**
 * 应用区守卫（PLAN §9.4）：未登录 → `/login?next=<原路径>`。
 * 工作区成员身份由 `w/[workspaceSlug]/page.tsx` 再校验一层。
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) {
    const requestHeaders = await headers();
    const pathname = requestHeaders.get('x-pathname') ?? '/';
    redirect(`/login?next=${encodeURIComponent(pathname)}`);
  }
  return <Providers>{children}</Providers>;
}
