import bcrypt from 'bcryptjs';

/**
 * 密码哈希（PLAN §9.2）：bcryptjs cost 12，纯 JS，alpine 无需编译。
 * 密码永不进入日志或响应。
 */

const COST = 12;

/** 登录失败时对比用的固定哈希，减少用户枚举的时序差异。 */
const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEe.5Y9n0b6u0q5B6K0w6XqZ0rZq7jF7YyK';

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, COST);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function equalizeTiming(password: string): Promise<void> {
  await bcrypt.compare(password, DUMMY_HASH).catch(() => false);
}
