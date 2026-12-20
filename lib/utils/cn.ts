/**
 * 极简 className 合并（M0 不引入 clsx / tailwind-merge）。
 * 传 false / null / undefined 会被忽略。
 */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
