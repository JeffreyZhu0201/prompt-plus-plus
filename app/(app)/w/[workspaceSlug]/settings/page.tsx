import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { SettingsShell } from '@/components/settings/settings-shell';
import { WorkspaceSettingsForm } from '@/components/settings/workspace-settings-form';
import { getSessionUser } from '@/lib/auth/session';
import { connectDB } from '@/lib/db/mongoose';
import { Membership, Workspace } from '@/lib/db/models';
import type { Role } from '@/lib/db/models/constants';

export const metadata: Metadata = { title: '工作区设置 · Prompt++' };
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type WorkspaceSettingsPageProps = {
  params: Promise<{ workspaceSlug: string }>;
};

/** `/w/[workspaceSlug]/settings`（PLAN §2.2）：成员校验；仅 owner 可改名。 */
export default async function WorkspaceSettingsPage({ params }: WorkspaceSettingsPageProps) {
  const { workspaceSlug } = await params;
  const session = await getSessionUser();
  if (!session) {
    redirect(`/login?next=${encodeURIComponent(`/w/${workspaceSlug}/settings`)}`);
  }

  await connectDB();
  const workspace = await Workspace.findOne({ slug: workspaceSlug, archivedAt: null })
    .select('_id name slug plan')
    .lean();
  if (!workspace) notFound();

  const membership = await Membership.findOne({
    workspaceId: workspace._id,
    userId: session.id,
  })
    .select('role')
    .lean();
  if (!membership) notFound();

  const role = membership.role as Role;
  const base = { workspaceSlug: workspace.slug, workspaceRole: role };

  if (role !== 'owner') {
    return (
      <SettingsShell {...base}>
        <header className="settings-header">
          <p className="type-caption settings-kicker">工作区</p>
          <h1 className="type-title">工作区设置</h1>
          <p className="type-body settings-lead" role="status">
            仅工作区所有者可以修改设置。你当前是{role === 'editor' ? '编辑者' : '只读成员'}
            ，仍可返回工作台使用模板。
          </p>
        </header>
        <p>
          <Link href={`/w/${workspace.slug}`} className="btn-line">
            返回工作台
          </Link>
        </p>
      </SettingsShell>
    );
  }

  const memberCount = await Membership.countDocuments({ workspaceId: workspace._id });

  return (
    <SettingsShell {...base}>
      <WorkspaceSettingsForm
        workspace={{
          id: workspace._id.toString(),
          name: workspace.name,
          slug: workspace.slug,
          plan: workspace.plan,
        }}
        memberCount={memberCount}
      />
    </SettingsShell>
  );
}
