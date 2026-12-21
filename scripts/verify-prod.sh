#!/usr/bin/env sh
# 验证生产栈（PLAN M4 验收）：
#   compose config → 构建启动 → 等待 https://…/api/health=200 → HTTP→HTTPS 301 → Mongo 停机 503 → 恢复 200
# 本机无 docker 时无法运行；在装有 Docker Compose v2 的机器上执行：npm run verify:prod
# 说明：默认使用 curl -k 接受自签/本地证书；可用 STRICT_TLS=1 要求校验证书。
set -eu

cd "$(dirname "$0")/.."

COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.prod}"
HTTPS_URL="${HTTPS_URL:-https://localhost}"
HTTP_URL="${HTTP_URL:-http://localhost}"
CURL_TLS="-k"
[ "${STRICT_TLS:-0}" = "1" ] && CURL_TLS=""

if [ ! -f "$ENV_FILE" ]; then
  echo "缺少 $ENV_FILE：先 cp .env.prod.example .env.prod 并填写 APP_URL / AUTH_SECRET / MONGO_* 密码。" >&2
  exit 1
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "未找到 docker，无法验证生产栈（本脚本需在装有 Docker 的机器上运行）。" >&2
  exit 1
fi

compose() {
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
}

echo "== 1/5 docker compose config =="
compose config -q
echo "ok"

mkdir -p docker/certs
if [ ! -f docker/certs/fullchain.pem ] || [ ! -f docker/certs/privkey.pem ]; then
  if [ "${ALLOW_SELF_SIGNED:-1}" = "1" ] && command -v openssl >/dev/null 2>&1; then
    echo "未发现证书：生成 2 天期自签证书用于本地验证（docker/certs 已忽略，不会提交；生产请用正式证书）"
    openssl req -x509 -newkey rsa:2048 -nodes \
      -keyout docker/certs/privkey.pem -out docker/certs/fullchain.pem \
      -days 2 -subj "/CN=localhost" >/dev/null 2>&1
    chmod 600 docker/certs/privkey.pem
  else
    echo "缺少 docker/certs/fullchain.pem 与 privkey.pem；请放置 TLS 证书后重试。" >&2
    exit 1
  fi
fi

echo "== 2/5 build & up -d =="
compose up -d --build

wait_health() {
  expected="$1"
  attempts="${2:-60}"
  i=0
  last="none"
  while [ "$i" -lt "$attempts" ]; do
    # shellcheck disable=SC2086
    code=$(curl $CURL_TLS -sS -o /tmp/pp-health-body.txt -w '%{http_code}' "$HTTPS_URL/api/health" 2>/dev/null || true)
    last="${code:-none}"
    if [ "$last" = "$expected" ]; then
      cat /tmp/pp-health-body.txt
      echo
      return 0
    fi
    i=$((i + 1))
    sleep 2
  done
  echo "健康检查未在预期时间内返回 $expected（最后状态码：$last）" >&2
  return 1
}

echo "== 3/5 等待 $HTTPS_URL/api/health = 200 =="
if ! wait_health 200 60; then
  compose logs --tail=80 app nginx mongo >&2 || true
  exit 1
fi
echo "ok"

echo "== 4/5 HTTP → HTTPS 301 =="
# shellcheck disable=SC2086
redirect=$(curl $CURL_TLS -s -o /dev/null -w '%{http_code} %{redirect_url}' "$HTTP_URL/" || true)
echo "$redirect"
case "$redirect" in
  301\ https://*|308\ https://*) ;;
  *)
    echo "HTTP 未跳转到 HTTPS（期望 301 https://…）" >&2
    exit 1
    ;;
esac

echo "== 5/5 Mongo 停机 → /api/health 503 → 恢复 → 200 =="
compose stop mongo >/dev/null
if ! wait_health 503 45; then
  compose start mongo >/dev/null || true
  compose logs --tail=60 app >&2 || true
  exit 1
fi
compose start mongo >/dev/null
if ! wait_health 200 60; then
  compose logs --tail=60 app mongo >&2 || true
  exit 1
fi
echo "ok"

echo "verify:prod 全部通过（停止：docker compose -f $COMPOSE_FILE --env-file $ENV_FILE down）"
