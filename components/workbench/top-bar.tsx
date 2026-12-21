'use client';

import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, LogOut, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { AppearanceMenu } from '@/components/workbench/appearance-menu';
import {
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from '@/components/ui/menu';
import { apiFetch } from '@/lib/api/client';
import { meQueryOptions } from '@/lib/query/client';
import { cn } from '@/lib/utils/cn';
import { initials } from '@/lib/workbench/format';
import type { Role, WorkspaceInfo } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

type TopBarProps = {
  workspace: WorkspaceInfo;
  role: Role;
};

const ROLE_LABEL: Record<Role, string> = {
  owner: '所有者',
  editor: '编辑者',
  viewer: '只读成员',
};

/**
 * 顶栏 48px（PLAN §3.1 / §7.5）：品牌、工作区切换、搜索 ⌘K、外观、账号。
 */
export function TopBar({ workspace, role }: TopBarProps) {
  const router = useRouter();
  const [switching, setSwitching] = useState(false);
  const me = useQuery(meQueryOptions());
  const requestSearchFocus = useWorkbenchStore((state) => state.requestSearchFocus);
  const setMobilePanel = useWorkbenchStore((state) => state.setMobilePanel);
  const setVersionDrawerOpen = useWorkbenchStore((state) => state.setVersionDrawerOpen);

  const user = me.data?.user;
  const workspaces = me.data?.workspaces ?? [];

  function focusSearch() {
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) {
      setMobilePanel('templates');
    }
    setVersionDrawerOpen(false);
    requestSearchFocus();
  }

  async function handleLogout() {
    if (switching) return;
    setSwitching(true);
    try {
      await apiFetch<unknown>('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // 会话可能已过期：仍然回到登录页
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <header className="workbench__topbar topbar" role="banner" aria-label="工作台顶栏">
      <span className="topbar__brand type-heading">Prompt++</span>

      <DropdownMenu>
        <DropdownTrigger asChild>
          <button
            type="button"
            className="topbar__workspace"
            aria-label={`当前工作区：${workspace.name}，切换工作区`}
            title="切换工作区"
          >
            <span className="topbar__workspace-name">{workspace.name}</span>
            <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </DropdownTrigger>
        <DropdownContent align="start">
          <DropdownLabel>工作区</DropdownLabel>
          {workspaces.length === 0 ? (
            <DropdownItem disabled>{workspace.name}</DropdownItem>
          ) : (
            workspaces.map((item) => (
              <DropdownItem
                key={item.id}
                icon={
                  item.slug === workspace.slug ? (
                    <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                  ) : null
                }
                onSelect={() => {
                  if (item.slug !== workspace.slug) router.push(`/w/${item.slug}`);
                }}
              >
                {item.name}
                <span className="menu-item__meta">{item.slug}</span>
              </DropdownItem>
            ))
          )}
          <DropdownSeparator />
          <DropdownItem disabled icon={null}>
            <span className="menu-item__meta">当前角色：{ROLE_LABEL[role]}</span>
          </DropdownItem>
        </DropdownContent>
      </DropdownMenu>

      <span className="topbar__spacer" />

      <button
        type="button"
        className="topbar__search"
        onClick={focusSearch}
        title="搜索模板（⌘K / Ctrl+K）"
        aria-label="搜索模板，快捷键 Command K"
      >
        <Search size={14} strokeWidth={1.5} aria-hidden="true" />
        <span className="topbar__search-label">搜索模板</span>
        <kbd className="topbar__search-key">⌘K</kbd>
      </button>

      <AppearanceMenu />

      <DropdownMenu>
        <DropdownTrigger asChild>
          <button
            type="button"
            className="topbar__user"
            aria-label={`账号：${user?.name ?? '用户'}`}
            title={user?.email ?? '账号'}
          >
            <span className={cn('topbar__avatar')} aria-hidden="true">
              {initials(user?.name ?? '')}
            </span>
            <span className="topbar__user-name">{user?.name ?? '我的账号'}</span>
          </button>
        </DropdownTrigger>
        <DropdownContent align="end">
          <DropdownLabel>
            <span className="topbar__user-label">{user?.name ?? '我的账号'}</span>
            {user?.email ? <span className="topbar__user-email">{user.email}</span> : null}
          </DropdownLabel>
          <DropdownSeparator />
          <DropdownItem onSelect={() => router.push('/settings/profile')}>个人资料</DropdownItem>
          <DropdownItem onSelect={() => router.push('/settings/appearance')}>
            外观与字号
          </DropdownItem>
          {role === 'owner' ? (
            <DropdownItem onSelect={() => router.push(`/w/${workspace.slug}/settings`)}>
              工作区设置
            </DropdownItem>
          ) : null}
          <DropdownSeparator />
          <DropdownItem
            icon={<LogOut size={14} strokeWidth={1.5} aria-hidden="true" />}
            onSelect={() => {
              void handleLogout();
            }}
            disabled={switching}
          >
            {switching ? '退出中…' : '退出登录'}
          </DropdownItem>
        </DropdownContent>
      </DropdownMenu>
    </header>
  );
}
