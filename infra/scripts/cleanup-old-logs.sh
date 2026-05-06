#!/bin/bash
# audit_logs / client_logs 90일 retention 정리.
# cron으로 매일 새벽 실행. 멱등.
#
# Batch DELETE (LIMIT N) 루프 — 누적 row가 많아도 lock 시간 짧게 유지.
#
# 옵션 환경변수:
#   RETAIN_DAYS=90        # 보존 일수
#   BATCH_SIZE=10000      # 한 번 DELETE row 수
#   MAX_BATCHES=1000      # 안전장치: 최대 batch 횟수 (10000 * 1000 = 1000만 row까지)

set -euo pipefail

COMPOSE_DIR="${COMPOSE_DIR:-/opt/campfire/infra/docker}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env}"
RETAIN_DAYS="${RETAIN_DAYS:-90}"
BATCH_SIZE="${BATCH_SIZE:-10000}"
MAX_BATCHES="${MAX_BATCHES:-1000}"

cd "$COMPOSE_DIR"
set -a; . "$ENV_FILE"; set +a

DB_USER_VAL="${DB_USER:-campfire}"
DB_NAME_VAL="${DB_NAME:-campfire}"

run_psql() {
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
    psql -U "$DB_USER_VAL" -d "$DB_NAME_VAL" -tAc "$1"
}

cleanup_table() {
  local table="$1"
  local total=0
  local batch
  for ((i = 0; i < MAX_BATCHES; i++)); do
    batch=$(run_psql "
      WITH old AS (
        SELECT id FROM \"${table}\"
        WHERE created_at < NOW() - INTERVAL '${RETAIN_DAYS} days'
        LIMIT ${BATCH_SIZE}
      )
      DELETE FROM \"${table}\" WHERE id IN (SELECT id FROM old) RETURNING 1;
    " | wc -l | tr -d ' ')
    total=$((total + batch))
    if [ "$batch" -lt "$BATCH_SIZE" ]; then
      break
    fi
  done
  echo "[cleanup-old-logs] ${table}: ${total} rows deleted"
}

echo "[cleanup-old-logs] 시작 (retention=${RETAIN_DAYS}일, batch=${BATCH_SIZE})"
cleanup_table audit_logs
cleanup_table client_logs
echo "[cleanup-old-logs] 완료"
