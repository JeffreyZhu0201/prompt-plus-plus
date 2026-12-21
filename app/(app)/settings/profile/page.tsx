import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { ProfileSettings } from '@/components/settings/profile-settings';
import { getSessionUser } from '@/lib/auth/session';
import { connectDB } from '@/lib/db/mongoose';
import { User } from '@/lib/db/models';

export const metadata: Metadata = { title: '个人资料 · Prompt++' };
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function ProfileSettingsPage() {
  const session = await getSessionUser();
  if (!session) redirect('/login?next=/settings/profile');

  await connectDB();
  const user = await User.findById(session.id).select('name email').lean();
  if (!user) redirect('/login');

  return <ProfileSettings initialName={user.name} email={user.email} />;
}
