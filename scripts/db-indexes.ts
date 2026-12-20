import mongoose from 'mongoose';

import { ensureIndexes, printIndexReport } from '../lib/db/indexes';
import { loadEnvFile } from './lib/load-env';

loadEnvFile();

async function main() {
  const reports = await ensureIndexes();
  printIndexReport(reports);
  console.log(`\n✓ 索引已就绪（${reports.length} 个集合，幂等可重复执行）`);
}

main()
  .catch((error: unknown) => {
    console.error('✗ db:indexes 失败：', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => undefined);
  });
