import { LIMITS } from '@/lib/limits';

/** 标签输入（2026-12-22 优化）：Tab/回车成 chip、去重、长度与数量限额。 */

export function splitTagText(text: string): string[] {
  return text
    .split(/[,，、\s]+/)
    .map((part) => part.trim().replace(/^#+/, ''))
    .filter(Boolean);
}

export function normalizeTag(value: string): string {
  return value.trim().replace(/^#+/, '');
}

export type AddTagsResult = {
  tags: string[];
  error: string | null;
  /** 为 true 时保留输入框文本（超长/超量），false 时清空（成功或纯重复）。 */
  keepText: boolean;
  changed: boolean;
};

export function addTagsFromText(
  existing: string[],
  text: string,
  options: { maxTags?: number; maxLength?: number } = {},
): AddTagsResult {
  const maxTags = options.maxTags ?? LIMITS.tags;
  const maxLength = options.maxLength ?? LIMITS.tagLength;
  const parts = Array.from(new Set(splitTagText(text).map(normalizeTag).filter(Boolean)));
  if (parts.length === 0) return { tags: existing, error: null, keepText: false, changed: false };

  const tooLong = parts.find((part) => Array.from(part).length > maxLength);
  if (tooLong) {
    return {
      tags: existing,
      error: `单个标签不能超过 ${maxLength} 字`,
      keepText: true,
      changed: false,
    };
  }

  const additions = parts.filter((part) => !existing.includes(part));
  if (existing.length + additions.length > maxTags) {
    return {
      tags: existing,
      error: `标签最多 ${maxTags} 个`,
      keepText: true,
      changed: false,
    };
  }

  if (additions.length === 0)
    return { tags: existing, error: null, keepText: false, changed: false };
  return { tags: [...existing, ...additions], error: null, keepText: false, changed: true };
}
