/**
 * 工作台里的一致性日期展示（本地时区）：
 * 刚刚 / n 分钟前 / 今天 HH:mm / 昨天 HH:mm / MM-dd / yyyy-MM-dd。
 *
 * 仅用原生 Date 的少量格式化，避免把 date-fns 打进首屏（首屏 JS ≤180KB gzip）。
 */

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function parseDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function timeOfDay(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatRelativeTime(
  iso: string | null | undefined,
  now: number = Date.now(),
): string {
  const date = parseDate(iso);
  if (!date) return '—';
  const diffMs = now - date.getTime();
  if (diffMs >= 0 && diffMs < 60_000) return '刚刚';
  if (diffMs >= 0 && diffMs < 3_600_000) {
    return `${Math.max(1, Math.floor(diffMs / 60_000))} 分钟前`;
  }
  const today = new Date(now);
  if (sameDay(date, today)) return `今天 ${timeOfDay(date)}`;
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  if (sameDay(date, yesterday)) return `昨天 ${timeOfDay(date)}`;
  if (date.getFullYear() === today.getFullYear()) {
    return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatAbsoluteTime(iso: string | null | undefined): string {
  const date = parseDate(iso);
  if (!date) return '未知时间';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${timeOfDay(date)}`;
}

export function formatVersionTime(
  iso: string | null | undefined,
  now: number = Date.now(),
): string {
  return formatRelativeTime(iso, now);
}

export function initials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'P';
  const first = Array.from(trimmed)[0] ?? 'P';
  return first.toUpperCase();
}

export function formatCount(value: number): string {
  if (value >= 10_000) return `${(value / 10_000).toFixed(1)} 万`;
  return String(value);
}

/** 按码位计数字符（与 PLAN §6.5 一致，兼容 emoji）。 */
export function textLength(value: string): number {
  return Array.from(value).length;
}
