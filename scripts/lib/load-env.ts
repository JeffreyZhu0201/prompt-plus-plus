/**
 * 轻量 .env 加载：优先使用 Node 内置 loadEnvFile（Node ≥20.12），
 * 缺失时静默跳过，让 `MONGODB_URI=... npm run db:indexes` 等显式注入方式仍可用。
 */
export function loadEnvFile(path = '.env') {
  try {
    process.loadEnvFile?.(path);
  } catch {
    // 文件不存在或 Node 版本不支持：忽略，依赖外部已注入的环境变量
  }
}
