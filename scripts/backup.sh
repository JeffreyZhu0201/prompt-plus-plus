#!/usr/bin/env sh
# MongoDB 备份（PLAN §8.8）：mongodump --gzip 到 ./backups/promptpp-<UTC时间戳>.archive.gz
# 保留最近 BACKUP_KEEP（默认 7）份；同时写 .sha256 校验文件。
#
# 两种模式：
#   1) 默认：通过 compose.prod.yml 在 mongo 容器内执行 mongodump（需栈已启动）
#   2) 设置 MONGODB_URI：使用本机 mongodump（需安装 MongoDB Database Tools）
#
# 用法：npm run backup   或   BACKUP_KEEP=14 MONGODB_URI='mongodb://…' sh scripts/backup.sh
set -eu

cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_KEEP="${BACKUP_KEEP:-7}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.prod}"
DB_NAME="${MONGODB_DB:-promptpp}"

mkdir -p "$BACKUP_DIR"
stamp=$(date -u +%Y%m%d-%H%M%S)
target="$BACKUP_DIR/promptpp-$stamp.archive.gz"
partial="$target.partial"

cleanup() {
  rm -f "$partial"
}
trap cleanup EXIT INT TERM

if [ -n "${MONGODB_URI:-}" ]; then
  if ! command -v mongodump >/dev/null 2>&1; then
    echo "MONGODB_URI 已设置，但本机未找到 mongodump（MongoDB Database Tools）。" >&2
    exit 1
  fi
  echo "== mongodump → $target =="
  mongodump --uri "$MONGODB_URI" --db "$DB_NAME" --gzip --archive="$partial"
else
  if ! command -v docker >/dev/null 2>&1; then
    echo "未找到 docker；请安装 Docker，或设置 MONGODB_URI 使用本机 mongodump。" >&2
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
  echo "== docker compose exec mongo mongodump → $target =="
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T mongo sh -c \
    'mongodump --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db promptpp --gzip --archive' \
    > "$partial"
fi

mv "$partial" "$target"

# 校验文件（sha256）
(
  cd "$BACKUP_DIR"
  base=$(basename "$target")
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$base" > "$base.sha256"
  else
    shasum -a 256 "$base" > "$base.sha256"
  fi
)

# 轮转：按修改时间保留最新 BACKUP_KEEP 份
if [ "$BACKUP_KEEP" -gt 0 ] 2>/dev/null; then
  ls -1t "$BACKUP_DIR"/promptpp-*.archive.gz 2>/dev/null | while IFS= read -r file; do
    keep_counter=${keep_counter:-0}
    keep_counter=$((keep_counter + 1))
    if [ "$keep_counter" -gt "$BACKUP_KEEP" ]; then
      rm -f "$file" "$file.sha256"
      echo "已清理旧备份：$file"
    fi
  done
fi

echo "备份完成：$target（$(du -h "$target" | cut -f1)）"
