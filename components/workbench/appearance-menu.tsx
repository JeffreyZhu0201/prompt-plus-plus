'use client';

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

type ThemeChoice = 'light' | 'dark' | 'system';

const THEME_KEY = 'pp:theme';

const OPTIONS: ReadonlyArray<{
  value: ThemeChoice;
  label: string;
  hint: string;
  Icon: typeof Sun;
}> = [
  { value: 'light', label: '浅色', hint: '生成纸与墨', Icon: Sun },
  { value: 'dark', label: '深色', hint: '暖墨与宣纸白', Icon: Moon },
  { value: 'system', label: '跟随系统', hint: '随设备外观切换', Icon: Monitor },
];

function isThemeChoice(value: string | null): value is ThemeChoice {
  return value === 'light' || value === 'dark' || value === 'system';
}

function readStoredTheme(): ThemeChoice {
  if (typeof window === 'undefined') return 'system';
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return isThemeChoice(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

function applyTheme(choice: ThemeChoice): void {
  const prefersDark =
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = choice === 'dark' || (choice === 'system' && prefersDark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  try {
    window.localStorage.setItem(THEME_KEY, choice);
  } catch {
    // 隐私模式下仅本次会话生效
  }
}

/**
 * 外观菜单（PLAN §2.2 / §7.8）：浅色 / 深色 / 跟随系统。
 * 沿用 M0 的首帧脚本存储键 `pp:theme`，切换即时生效并异步写回 /me 偏好。
 */
export function AppearanceMenu() {
  const [choice, setChoice] = useState<ThemeChoice>('system');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const stored = readStoredTheme();
    setChoice(stored);
    applyTheme(stored);
  }, []);

  useEffect(() => {
    if (choice !== 'system' || typeof window === 'undefined') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => applyTheme('system');
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [choice]);

  function choose(next: ThemeChoice) {
    setChoice(next);
    applyTheme(next);
    setOpen(false);
    // 持久化到账号偏好（M1 PATCH /me）；失败不影响本地外观
    apiFetch<unknown>('/api/v1/me', {
      method: 'PATCH',
      body: JSON.stringify({ theme: next }),
    }).catch(() => undefined);
  }

  const ActiveIcon = OPTIONS.find((item) => item.value === choice)?.Icon ?? Monitor;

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
          {OPTIONS.map(({ value, label, hint, Icon }) => (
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
          ))}
        </DropdownRadioGroup>
      </DropdownContent>
    </DropdownMenu>
  );
}
