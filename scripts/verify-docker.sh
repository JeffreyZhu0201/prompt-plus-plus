#!/usr/bin/env sh
# 验证 Docker 开发栈：compose 配置 → 构建启动 → /api/health
# 用法：npm run verify:docker（或在项目根目录 sh scripts/verify-docker.sh）
set -eu

cd "$(dirname "$0")/.."

echo "== docker compose config =="
docker compose config >/dev/null
echo "ok"

echo "== docker compose up -d --build =="
docker compose up -d --build

echo "== waiting for http://localhost:3000/api/health =="
attempt=0
while [ "$attempt" -lt 45 ]; do
  if body=$(curl -fsS http://localhost:3000/api/health 2>/dev/null); then
    echo "$body"
    echo "health check ok（容器仍在前台运行：docker compose down 可停止）"
    exit 0
  fi
  attempt=$((attempt + 1))
  sleep 2
done

echo "health check failed after 90s" >&2
docker compose logs --tail=50 app >&2 || true
exit 1
