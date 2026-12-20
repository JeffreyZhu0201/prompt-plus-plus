import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db/mongoose';

/**
 * 健康检查（PLAN §8.2 / §8.7）：
 * - 正常：200 {status:"ok", db:"ok"}
 * - Mongo 不可达：503 {status:"degraded", db:"down"}
 *
 * 构建期不连库：路由标记 force-dynamic，连接只发生在 GET 内部。
 */

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HEALTH_TIMEOUT_MS = 1000;

async function checkDatabase(): Promise<boolean> {
  try {
    const connection = await connectDB();
    const db = connection.connection.db;
    if (!db) return false;
    // 1s 超时由外层 withTimeout 控制；ping 本身很快
    await db.admin().ping();
    return true;
  } catch {
    return false;
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

export async function GET() {
  const dbOk = await withTimeout(checkDatabase(), HEALTH_TIMEOUT_MS, false);

  if (dbOk) {
    return NextResponse.json(
      { status: 'ok', db: 'ok' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return NextResponse.json(
    { status: 'degraded', db: 'down' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
