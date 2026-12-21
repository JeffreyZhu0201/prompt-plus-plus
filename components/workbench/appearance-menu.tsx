'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  DropdownContent,
  DropdownLabel,
  DropdownMenu,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownTrigger,
} from '@/components/ui/menu';
import { apiFetch } from '@/lib/api/client';
import {
  THEME_OPTIONS,
  applyThemeChoice,
  isThemeChoice,
  readStoredTheme,
  type ThemeChoice,
} from '@/lib/appearance';
import { meQueryOptions } from '@/lib/query/client';

const ICONS = {
  light: Sun,
  dark: Moon,
  system: Monitor,
} as const;

/**
 * 外观菜单（PLAN §2.2 / §7.8）：浅色 / 深色 / 跟随系统。
 * 与 `/settings/appearance` 共用 `lib/appearance.ts`：切换即时生效、写 `pp:theme`，并异步写回 `/me` 偏好。
 */
export function AppearanceMenu() {
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<ThemeChoice>('system');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const stored = readStoredTheme();
    setChoice(stored);
    applyThemeChoice(stored);
  }, []);

  useEffect(() => {
    if (choice !== 'system' || typeof window === 'undefined') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => applyThemeChoice('system', { prefersDark: media.matches });
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [choice]);

  function choose(next: ThemeChoice) {
    setChoice(next);
    applyThemeChoice(next);
    setOpen(false);
    // 持久化到账号偏好（PATCH /me）；失败不影响本地外观
    apiFetch<unknown>('/api/v1/me', {
      method: 'PATCH',
      body: JSON.stringify({ theme: next }),
    })
      .then(() => queryClient.invalidateQueries({ queryKey: meQueryOptions().queryKey }))
      .catch(() => undefined);
  }

  const ActiveIcon = ICONS[choice];

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownTrigger asChild>
        <button type="button" className="topbar__action" aria-label="外观设置" title="外观">
          <ActiveIcon size={15} strokeWidth={1.5} aria-hidden="true" />
          <span className="topbar__action-label">外观</span>
          <ChevronDown size={12} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </DropdownTrigger>
      <DropdownContent align="end">
        <DropdownLabel>外观</DropdownLabel>
        <DropdownRadioGroup
          value={choice}
          onValueChange={(value) => {
            if (isThemeChoice(value)) choose(value);
          }}
        >
          {THEME_OPTIONS.map(({ value, label, hint }) => {
            const Icon = ICONS[value];
            return (
              <DropdownRadioItem key={value} value={value} checked={choice === value}>
                <span className="appearance-item">
                  <span className="appearance-item__label">
                    <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
                    {label}
                    {choice === value ? (
                      <Check size={13} strokeWidth={1.5} aria-hidden="true" />
                    ) : null}
                  </span>
                  <span className="appearance-item__hint">{hint}</span>
                </span>
              </DropdownRadioItem>
            );
          })}
        </DropdownRadioGroup>
      </DropdownContent>
    </DropdownMenu>
  );
}
