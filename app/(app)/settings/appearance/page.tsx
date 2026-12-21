import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { AppearanceSettings } from '@/components/settings/appearance-settings';
import { getSessionUser } from '@/lib/auth/session';
import { connectDB } from '@/lib/db/mongoose';
import { User } from '@/lib/db/models';
import { BODY_SIZES, THEMES, type BodySize, type Theme } from '@/lib/db/models/constants';

export const metadata: Metadata = { title: '外观与字号 · Prompt++' };
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function AppearanceSettingsPage() {
  const session = await getSessionUser();
  if (!session) redirect('/login?next=/settings/appearance');

  await connectDB();
  const user = await User.findById(session.id).select('theme bodySize').lean();
  if (!user) redirect('/login');

  const theme: Theme = THEMES.includes(user.theme) ? user.theme : 'system';
  const bodySize: BodySize = BODY_SIZES.includes(user.bodySize) ? user.bodySize : 14;

  return <AppearanceSettings initialTheme={theme} initialBodySize={bodySize} />;
}
