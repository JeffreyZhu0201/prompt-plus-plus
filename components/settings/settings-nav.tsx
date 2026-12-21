'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils/cn';
import type { Role } from '@/lib/workbench/types';

type SettingsNavProps = {
  workspaceSlug: string | null;
  workspaceRole: Role | null;
};

/** 设置区左侧导航（PLAN §2.1）：1px 线 + 当前项 2px 强调条，无卡片。 */
export function SettingsNav({ workspaceSlug, workspaceRole }: SettingsNavProps) {
  const pathname = usePathname();
  const links: Array<{ href: string; label: string; match: string }> = [
    ...(workspaceSlug
      ? [{ href: `/w/${workspaceSlug}`, label: '工作台', match: `/w/${workspaceSlug}` }]
      : []),
    { href: '/settings/profile', label: '个人资料', match: '/settings/profile' },
    { href: '/settings/appearance', label: '外观与字号', match: '/settings/appearance' },
    ...(workspaceSlug && workspaceRole === 'owner'
      ? [
          {
            href: `/w/${workspaceSlug}/settings`,
            label: '工作区设置',
            match: `/w/${workspaceSlug}/settings`,
          },
        ]
      : []),
  ];

  return (
    <nav className="settings-nav" aria-label="设置导航">
      <ul className="settings-nav__list">
        {links.map((link) => {
          const active = pathname === link.match;
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                className={cn('settings-nav__link', active && 'settings-nav__link--active')}
                aria-current={active ? 'page' : undefined}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
