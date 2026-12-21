#!/usr/bin/env sh
# MongoDB 恢复（PLAN §8.8）：mongorestore --drop --gzip 从备份归档恢复。
#
# 用法（必须显式确认，防止误操作覆盖数据）：
#   sh scripts/restore.sh backups/promptpp-20260101-030000.archive.gz --yes
#   npm run restore -- backups/promptpp-20260101-030000.archive.gz --yes
#
# 模式：
#   1) 默认：通过 compose.prod.yml 在 mongo 容器内执行（栈需已启动）
#   2) 设置 MONGODB_URI：使用本机 mongorestore
set -eu

cd "$(dirname "$0")/.."

ARCHIVE="${1:-}"
CONFIRM="${2:-}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.prod}"

usage() {
  echo "用法：sh scripts/restore.sh <备份文件.archive.gz> --yes" >&2
  echo "注意：恢复使用 mongorestore --drop，会覆盖目标库中同名集合的数据。" >&2
}

if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  usage
  exit 2
fi
if [ "$CONFIRM" != "--yes" ]; then
  echo "拒绝执行：恢复会覆盖现有数据。确认后请在命令末尾追加 --yes。" >&2
  usage
  exit 2
fi

# 若存在 .sha256 校验文件，先校验归档完整性
if [ -f "$ARCHIVE.sha256" ]; then
  dir=$(dirname "$ARCHIVE")
  base=$(basename "$ARCHIVE")
  echo "== 校验备份完整性 =="
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$dir" && sha256sum -c "$base.sha256")
  else
    (cd "$dir" && shasum -a 256 -c "$base.sha256")
  fi
else
  echo "提示：未找到 $ARCHIVE.sha256，跳过哈希校验。" >&2
fi

if [ -n "${MONGODB_URI:-}" ]; then
  if ! command -v mongorestore >/dev/null 2>&1; then
    echo "MONGODB_URI 已设置，但本机未找到 mongorestore（MongoDB Database Tools）。" >&2
    exit 1
  fi
  echo "== mongorestore --drop ← $ARCHIVE =="
  mongorestore --uri "$MONGODB_URI" --gzip --archive="$ARCHIVE" --drop
else
  if ! command -v docker >/dev/null 2>&1; then
    echo "未找到 docker；请安装 Docker，或设置 MONGODB_URI 使用本机 mongorestore。" >&2
    exit 1
  fi
  if [ ! -f "$ENV_FILE" ]; then
    echo "缺少 $ENV_FILE；请先准备生产环境变量文件。" >&2
    exit 1
  fi
  if ! docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps --status running --services 2>/dev/null | grep -qx 'mongo'; then
    echo "mongo 容器未运行；先 docker compose -f $COMPOSE_FILE --env-file $ENV_FILE up -d" >&2
    exit 1
  fi
  echo "== docker compose exec mongo mongorestore --drop ← $ARCHIVE =="
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T mongo sh -c \
    'mongorestore --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --drop --gzip --archive' \
    < "$ARCHIVE"
fi

echo "恢复完成：$ARCHIVE"
