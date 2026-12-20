import type { Db } from 'mongodb';

/**
 * 迁移注册表（PLAN §8.8）。
 *
 * 每条迁移必须有稳定且唯一的 id；`scripts/migrate.ts` 在 `migrations`
 * 集合里记录已执行 id，重复执行自动跳过。M1 只有一条 baseline no-op。
 */
export type Migration = {
  id: string;
  description: string;
  up(db: Db): Promise<void>;
};

export const migrations: Migration[] = [
  {
    id: '2026-12-19-0001-m1-baseline',
    description: 'M1 baseline：7 个集合与索引由 db:indexes 创建，无数据变更',
    async up() {
      // no-op：为后续结构演进预留版本位
    },
  },
];
