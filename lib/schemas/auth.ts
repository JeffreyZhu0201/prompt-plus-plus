import { z } from 'zod';

import { LIMITS } from '@/lib/limits';

import { emailSchema } from './common';

const passwordSchema = z
  .string()
  .min(LIMITS.passwordMin, `密码至少 ${LIMITS.passwordMin} 个字符`)
  .max(LIMITS.passwordMax, '密码过长');

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1, '昵称不能为空').max(LIMITS.userName, '昵称过长'),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, '请输入密码').max(LIMITS.passwordMax, '密码过长'),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码').max(LIMITS.passwordMax, '密码过长'),
  newPassword: passwordSchema,
});
