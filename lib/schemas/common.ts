import { z } from 'zod';

/** ObjectId 字符串（Mongo _id 为 24 位十六进制）。 */
export const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'id 格式不正确');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 邮箱统一 trim + 小写（PLAN §9.2）。 */
export const emailSchema = z
  .string()
  .trim()
  .max(160, '邮箱过长')
  .transform((value) => value.toLowerCase())
  .refine((value) => EMAIL_PATTERN.test(value), '邮箱格式不正确');

export function buildQuery(searchParams: URLSearchParams): Record<string, string> {
  const query: Record<string, string> = {};
  for (const [key, value] of searchParams.entries()) query[key] = value;
  return query;
}
