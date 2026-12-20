import mongoose from 'mongoose';

import { connectDB } from '../lib/db/mongoose';
import { migrations } from '../migrations';
import { loadEnvFile } from './lib/load-env';

loadEnvFile();

const COLLECTION = 'migrations';

async function main() {
  const command = process.argv[2] ?? 'up';
  if (command !== 'up' && command !== 'status') {
    console.error(`未知命令：${command}（可用：up | status）`);
    process.exitCode = 1;
    return;
  }

  const connection = await connectDB();
  const db = connection.connection.db;
  if (!db) throw new Error('数据库未连接');

  const collection = db.collection<{ _id: string; description: string; appliedAt: Date }>(
    COLLECTION,
  );
  const applied = await collection.find({}).sort({ _id: 1 }).toArray();
  const appliedIds = new Set(applied.map((doc) => doc._id));

  if (command === 'status') {
    console.log(`已执行 ${applied.length} 条迁移：`);
    for (const doc of applied) {
      console.log(`  ✓ ${doc._id}  ${doc.description}  (${doc.appliedAt.toISOString()})`);
    }
    const pending = migrations.filter((item) => !appliedIds.has(item.id));
    console.log(pending.length === 0 ? '无待执行迁移' : `待执行 ${pending.length} 条：`);
    for (const item of pending) console.log(`  · ${item.id}  ${item.description}`);
    return;
  }

  let count = 0;
  for (const migration of migrations) {
    if (appliedIds.has(migration.id)) {
      console.log(`= 跳过 ${migration.id}（已执行）`);
      continue;
    }
    console.log(`→ 执行 ${migration.id}  ${migration.description}`);
    await migration.up(db);
    await collection.insertOne({
      _id: migration.id,
      description: migration.description,
      appliedAt: new Date(),
    });
    count += 1;
  }

  console.log(count === 0 ? '✓ 没有待执行的迁移' : `✓ 已执行 ${count} 条迁移`);
}

main()
  .catch((error: unknown) => {
    console.error('✗ migrate 失败：', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => undefined);
  });
