import { notFound } from 'next/navigation';

import { WorkbenchShell } from '@/components/workbench/workbench-shell';
import { getSessionUser } from '@/lib/auth/session';
import { connectDB } from '@/lib/db/mongoose';
import { Membership, Workspace } from '@/lib/db/models';

type WorkbenchPageProps = {
  // Next.js 15：动态路由 params 为 Promise
  params: Promise<{ workspaceSlug: string }>;
};

/**
 * 工作区成员校验（PLAN §9.4）：不存在 / 非成员一律 404，
 * 不泄露工作区是否存在。
 */
export default async function WorkbenchPage({ params }: WorkbenchPageProps) {
  const { workspaceSlug } = await params;

  const user = await getSessionUser();
  if (!user) notFound();

  await connectDB();
  const workspace = await Workspace.findOne({ slug: workspaceSlug, archivedAt: null })
    .select('_id')
    .lean();
  if (!workspace) notFound();

  const membership = await Membership.exists({ workspaceId: workspace._id, userId: user.id });
  if (!membership) notFound();

  return <WorkbenchShell workspaceSlug={workspaceSlug} />;
}
