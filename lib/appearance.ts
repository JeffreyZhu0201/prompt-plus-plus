import type { BodySize, Theme } from '@/lib/db/models/constants';

/**
 * 外观偏好（PLAN §7.8 / §2.2 / M4）：
 * - 主题：浅色 / 深色 / 跟随系统，存储键 `pp:theme`（与首帧脚本共用）；
 * - 字号：13 / 14（默认）/ 16，只影响 body 与 lead，存储键 `pp:bodySize`。
 *
 * 客户端与测试共用；不读取任何服务端环境变量。
 */

export type ThemeChoice = Theme;
export type BodySizeChoice = BodySize;

export const THEME_STORAGE_KEY = 'pp:theme';
export const BODY_SIZE_STORAGE_KEY = 'pp:bodySize';

export type ThemeOption = {
  value: ThemeChoice;
  label: string;
  hint: string;
};

export const THEME_OPTIONS: readonly ThemeOption[] = [
  { value: 'light', label: '浅色', hint: '生成纸与墨' },
  { value: 'dark', label: '深色', hint: '暖墨与宣纸白' },
  { value: 'system', label: '跟随系统', hint: '随设备外观切换' },
] as const;

export type BodySizeOption = {
  value: BodySizeChoice;
  label: string;
  hint: string;
};

export const BODY_SIZE_OPTIONS: readonly BodySizeOption[] = [
  { value: 13, label: '紧凑', hint: '正文 13px，信息密度更高' },
  { value: 14, label: '默认', hint: '正文 14px，推荐' },
  { value: 16, label: '舒展', hint: '正文 16px，阅读更轻松' },
] as const;

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function isBodySizeChoice(value: unknown): value is BodySizeChoice {
  return value === 13 || value === 14 || value === 16;
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readStoredTheme(storage: Storage | null = safeStorage()): ThemeChoice {
  try {
    const stored = storage?.getItem(THEME_STORAGE_KEY) ?? null;
    return isThemeChoice(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function readStoredBodySize(storage: Storage | null = safeStorage()): BodySizeChoice {
  try {
    const stored = storage?.getItem(BODY_SIZE_STORAGE_KEY);
    const parsed = stored === null ? null : Number(stored);
    return isBodySizeChoice(parsed) ? parsed : 14;
  } catch {
    return 14;
  }
}

export function prefersDarkScheme(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): 'light' | 'dark' {
  if (choice === 'system') return prefersDark ? 'dark' : 'light';
  return choice === 'dark' ? 'dark' : 'light';
}

export function applyThemeChoice(
  choice: ThemeChoice,
  options: { storage?: Storage | null; prefersDark?: boolean } = {},
): 'light' | 'dark' {
  const prefersDark = options.prefersDark ?? prefersDarkScheme();
  const resolved = resolveTheme(choice, prefersDark);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved;
  }
  try {
    (options.storage ?? safeStorage())?.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // 隐私模式：仅本次会话生效
  }
  return resolved;
}

export function applyBodySize(
  size: BodySizeChoice,
  options: { storage?: Storage | null } = {},
): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.bodySize = String(size);
  }
  try {
    (options.storage ?? safeStorage())?.setItem(BODY_SIZE_STORAGE_KEY, String(size));
  } catch {
    // 隐私模式：仅本次会话生效
  }
}
