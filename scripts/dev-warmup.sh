#!/usr/bin/env bash
# Dev 서버 기동 직후 자주 쓰는 라우트를 한 번씩 GET해서 lazy compile을 미리 트리거합니다.
# 사용자가 첫 진입할 때 누적 컴파일 wait(2~4초)을 없애는 게 목적.
#
# 사용:
#   pnpm dev               # turbo dev로 web/api/admin 기동
#   pnpm dev:warm          # 별도 터미널에서 실행
#
# 환경변수로 호스트 override 가능: WEB=http://localhost:3000 ADMIN=http://localhost:3002 ./scripts/dev-warmup.sh

set -u

WEB="${WEB:-http://localhost:3000}"
ADMIN="${ADMIN:-http://localhost:3002}"
TIMEOUT="${TIMEOUT:-60}"

wait_for() {
  local url="$1"
  local label="$2"
  local elapsed=0
  printf "[warmup] %s 대기 (%s) " "$label" "$url"
  while ! curl -sf -o /dev/null -m 2 "$url"; do
    sleep 1
    elapsed=$((elapsed + 1))
    if [ "$elapsed" -ge "$TIMEOUT" ]; then
      printf "\n[warmup] timeout: %s\n" "$url"
      return 1
    fi
    printf "."
  done
  printf " ready (%ss)\n" "$elapsed"
}

warm() {
  local url="$1"
  printf "  %-55s " "$url"
  curl -s -o /dev/null -w "%{time_total}s (HTTP %{http_code})\n" -m "$TIMEOUT" "$url"
}

wait_for "$WEB" "web" || exit 1

echo "[warmup] web routes …"
for path in \
  "/login" \
  "/" \
  "/api/auth/session" \
  "/api/v1/platform/branding" \
  "/api/v1/users/me" \
  "/api/v1/notifications?limit=50" \
  "/api/v1/dm" \
  "/api/v1/classes" \
  "/api/socket-token"
do
  warm "$WEB$path"
done

wait_for "$ADMIN/admin" "admin" || exit 1

echo "[warmup] admin routes …"
for path in \
  "/admin" \
  "/admin/login" \
  "/admin/classes" \
  "/admin/users" \
  "/admin/monitoring"
do
  warm "$ADMIN$path"
done

echo "[warmup] done"
