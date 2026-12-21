import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { RegisterForm } from '@/components/auth/register-form';
import { getSessionUser } from '@/lib/auth/session';
import { listWorkspacesForUser } from '@/lib/services/workspaces';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: '注册 · Prompt++' };

function safeNextPath(value: string | string[] | undefined): string {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) return '/';
  return candidate;
}

type RegisterPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const params = await searchParams;
  const nextPath = safeNextPath(params.next);
  const user = await getSessionUser();
  if (user) {
    const workspaces = await listWorkspacesForUser(user.id);
    redirect(workspaces[0] ? `/w/${workspaces[0].slug}` : '/');
  }
  return <RegisterForm nextPath={nextPath} />;
}
