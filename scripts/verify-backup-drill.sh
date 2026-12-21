#!/usr/bin/env sh
# 备份 → 清空业务集合 → 恢复 → 核对文档数 演练（PLAN §8.8 / M4 验收）。
#
# 危险操作：会清空目标库的全部业务集合后再用刚生成的备份恢复。
# 默认对 compose.prod.yml 的生产栈执行；请先确认这是演练环境。
# 必须显式确认：sh scripts/verify-backup-drill.sh --yes
#
# 说明：清空采用「逐集合 deleteMany({})」而非 dropDatabase，
# 以保留 promptpp 库里的应用账号（app 用户）与集合索引；恢复仍按生产流程走 restore.sh（--drop）。
set -eu

cd "$(dirname "$0")/.."

CONFIRM="${1:-}"
if [ "$CONFIRM" != "--yes" ]; then
  echo "用法：sh scripts/verify-backup-drill.sh --yes" >&2
  echo "该脚本会清空生产库业务集合后用新备份恢复；请确认已在演练环境执行。" >&2
  exit 2
fi

COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.prod}"
DB_NAME="${MONGODB_DB:-promptpp}"
DRILL_DIR="${DRILL_DIR:-./backups/drill-$(date -u +%Y%m%d-%H%M%S)}"

MODE="compose"
if [ -n "${MONGODB_URI:-}" ]; then
  MODE="uri"
  for tool in mongosh mongodump mongorestore; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      echo "MONGODB_URI 模式需要本机 $tool（MongoDB Database Tools / mongosh）。" >&2
      exit 1
    fi
  done
else
  if ! command -v docker >/dev/null 2>&1; then
    echo "未找到 docker；请安装 Docker，或设置 MONGODB_URI 使用本机工具。" >&2
    exit 1
  fi
  if [ ! -f "$ENV_FILE" ]; then
    echo "缺少 $ENV_FILE。" >&2
    exit 1
  fi
  if ! docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps --status running --services 2>/dev/null | grep -qx 'mongo'; then
    echo "mongo 容器未运行；先启动生产栈。" >&2
    exit 1
  fi
fi

compose() {
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
}

run_counts() {
  js='const out={}; db.getCollectionNames().filter((c)=>!c.startsWith("system.")).sort().forEach((c)=>{ out[c]=db.getCollection(c).countDocuments(); }); print(JSON.stringify(out));'
  if [ "$MODE" = "uri" ]; then
    mongosh --quiet "$MONGODB_URI" --eval "$js"
  else
    compose exec -T mongo sh -c "mongosh --quiet --username root --password \"\$MONGO_INITDB_ROOT_PASSWORD\" --authenticationDatabase admin $DB_NAME --eval '$js'"
  fi
}

clear_business_collections() {
  js='db.getCollectionNames().filter((c)=>!c.startsWith("system.")).forEach((c)=>{ const r=db.getCollection(c).deleteMany({}); print(c + ": deleted " + r.deletedCount); });'
  if [ "$MODE" = "uri" ]; then
    mongosh --quiet "$MONGODB_URI" --eval "$js"
  else
    compose exec -T mongo sh -c "mongosh --quiet --username root --password \"\$MONGO_INITDB_ROOT_PASSWORD\" --authenticationDatabase admin $DB_NAME --eval '$js'"
  fi
}

cleanup() {
  # 备份保留在 DRILL_DIR 以便人工复核；不自动删除
  :
}
trap cleanup EXIT

mkdir -p "$DRILL_DIR"
echo "== 1/5 生成临时备份到 $DRILL_DIR =="
BACKUP_DIR="$DRILL_DIR" BACKUP_KEEP=2 sh scripts/backup.sh
ARCHIVE=$(ls -1t "$DRILL_DIR"/promptpp-*.archive.gz | head -n 1)
echo "备份文件：$ARCHIVE"

echo "== 2/5 记录清库前文档数 =="
BEFORE=$(run_counts)
echo "$BEFORE"

echo "== 3/5 清空业务集合 =="
clear_business_collections

AFTER_CLEAR=$(run_counts)
echo "$AFTER_CLEAR"
if echo "$AFTER_CLEAR" | grep -Eq ':[1-9][0-9]*'; then
  echo "清库后仍有非空集合，停止演练。" >&2
  exit 1
fi

echo "== 4/5 恢复备份（restore.sh --yes）=="
chmod +x scripts/restore.sh 2>/dev/null || true
sh scripts/restore.sh "$ARCHIVE" --yes

echo "== 5/5 核对恢复后的文档数 =="
AFTER=$(run_counts)
echo "$AFTER"

if [ "$BEFORE" = "$AFTER" ]; then
  echo "PASS：备份 → 清库 → 恢复 后各集合文档数完全一致"
  echo "演练备份保留在：$ARCHIVE"
  exit 0
fi

echo "FAIL：恢复前后文档数不一致" >&2
echo "before: $BEFORE" >&2
echo "after:  $AFTER" >&2
exit 1
