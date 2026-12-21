import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { LoginForm } from '@/components/auth/login-form';
import { getSessionUser } from '@/lib/auth/session';
import { listWorkspacesForUser } from '@/lib/services/workspaces';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: '登录 · Prompt++' };

function safeNextPath(value: string | string[] | undefined): string {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) return '/';
  return candidate;
}

type LoginPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = safeNextPath(params.next);
  const user = await getSessionUser();
  if (user) {
    if (nextPath !== '/' && !nextPath.startsWith('/login') && !nextPath.startsWith('/register')) {
      redirect(nextPath);
    }
    const workspaces = await listWorkspacesForUser(user.id);
    redirect(workspaces[0] ? `/w/${workspaces[0].slug}` : '/');
  }
  return <LoginForm nextPath={nextPath} />;
}
