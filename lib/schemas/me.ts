import { z } from 'zod';

import { BODY_SIZES, THEMES } from '@/lib/db/models/constants';
import { LIMITS } from '@/lib/limits';

export const mePatchSchema = z
  .object({
    name: z.string().trim().min(1, '昵称不能为空').max(LIMITS.userName, '昵称过长').optional(),
    theme: z.enum(THEMES).optional(),
    bodySize: z.union([z.literal(13), z.literal(14), z.literal(16)]).optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined || value.theme !== undefined || value.bodySize !== undefined,
    {
      message: '至少提供一个可修改字段',
    },
  )
  .refine((value) => value.bodySize === undefined || BODY_SIZES.includes(value.bodySize), {
    message: '字号只能是 13 / 14 / 16',
  });
