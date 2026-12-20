import mongoose from 'mongoose';

/**
 * Mongoose 全局连接缓存（PLAN §8.7）。
 *
 * - 仅在 Node runtime 中使用（`server-only` 守卫，禁止被打进客户端 bundle）；
 * - HMR / 多路由复用同一连接，避免开发环境连接数暴涨；
 * - 只建立连接，不注册模型（模型在 M1 加入 lib/db/models/*）。
 */

type MongooseCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  uri: string | null;
};

const globalForMongoose = globalThis as typeof globalThis & {
  __mongooseCache?: MongooseCache;
};

const cache: MongooseCache = (globalForMongoose.__mongooseCache ??= {
  conn: null,
  promise: null,
  uri: null,
});

export async function connectDB(): Promise<typeof mongoose> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not set');
  }

  // 复用连接；测试/脚本切换 URI 或断开后重新建立
  if (cache.conn && cache.conn.connection.readyState === 1 && cache.uri === uri) {
    return cache.conn;
  }
  if (cache.conn && (cache.conn.connection.readyState !== 1 || cache.uri !== uri)) {
    await cache.conn.disconnect().catch(() => undefined);
    cache.conn = null;
    cache.promise = null;
  }

  cache.uri = uri;
  cache.promise ??= mongoose
    .connect(uri, {
      dbName: process.env.MONGODB_DB ?? 'promptpp',
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      bufferCommands: false,
    })
    .catch((error: unknown) => {
      // 连接失败后允许下一次调用重新尝试，而不是永久卡在 rejected promise
      cache.promise = null;
      throw error;
    });

  cache.conn = await cache.promise;
  return cache.conn;
}
