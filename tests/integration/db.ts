import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

import { ensureIndexes } from '@/lib/db/indexes';

type Cache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  uri: string | null;
};

/**
 * 集成测试数据库：真实 mongodb-memory-server（不是 mock）。
 * 下载失败时退回 MONGODB_URI_TEST（若提供）；两者都不可用则显式失败，
 * 由测试文件标记 skip 并在报告中说明原因。
 */
export async function startTestDatabase(): Promise<{ stop: () => Promise<void> }> {
  let mongod: MongoMemoryServer | null = null;
  let uri: string;

  if (process.env.MONGODB_URI_TEST) {
    uri = process.env.MONGODB_URI_TEST;
  } else {
    mongod = await MongoMemoryServer.create();
    uri = mongod.getUri('promptpp_test');
  }

  process.env.MONGODB_URI = uri;
  process.env.MONGODB_DB = 'promptpp_test';
  const globalCache = globalThis as typeof globalThis & { __mongooseCache?: Cache };
  globalCache.__mongooseCache = { conn: null, promise: null, uri: null };

  await ensureIndexes();

  return {
    stop: async () => {
      await mongoose.disconnect().catch(() => undefined);
      globalCache.__mongooseCache = { conn: null, promise: null, uri: null };
      await mongod?.stop().catch(() => undefined);
    },
  };
}

export function mongoAvailabilityReason(): string {
  return process.env.MONGODB_URI_TEST
    ? '使用 MONGODB_URI_TEST'
    : 'mongodb-memory-server 无法下载或启动二进制';
}
