#!/bin/bash
# 배포 직전에 실행 — 현재 이미지 태그를 :rollback으로 보존 + DB 스냅샷 생성.
# 운영 서버에서 실행. 멱등.
set -euo pipefail

COMPOSE_DIR="${COMPOSE_DIR:-/opt/campfire/infra/docker}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
# 운영의 실제 env 파일은 .env (compose 기본값). .env.production은 템플릿.
ENV_FILE="${ENV_FILE:-.env}"
BACKUP_DIR="${BACKUP_DIR:-/opt/campfire/backups/pre-deploy}"
KEEP_SNAPSHOTS="${KEEP_SNAPSHOTS:-10}"
SERVICES=(web api admin)

cd "$COMPOSE_DIR"

# docker compose project name = compose 파일이 있는 디렉토리명. 이미지는 <project>-<service>:latest로 명명됨
PROJECT_NAME="$(basename "$COMPOSE_DIR")"

echo "[pre-deploy] 이미지 태그 보존 (project=$PROJECT_NAME)"
for svc in "${SERVICES[@]}"; do
  image="${PROJECT_NAME}-${svc}:latest"
  if docker image inspect "$image" >/dev/null 2>&1; then
    docker tag "$image" "${PROJECT_NAME}-${svc}:rollback"
    echo "  ✓ $image → ${PROJECT_NAME}-${svc}:rollback"
  else
    echo "  - $image 없음 (최초 배포로 추정) — skip"
  fi
done

# DB 스냅샷
mkdir -p "$BACKUP_DIR"
TS="$(date +%Y%m%d-%H%M%S)"
SNAPSHOT="$BACKUP_DIR/db-$TS.sql.gz"

echo "[pre-deploy] DB 스냅샷 → $SNAPSHOT"
# .env.production에서 DB 정보 읽기
set -a; . "$ENV_FILE"; set +a
DB_USER_VAL="${DB_USER:-campfire}"
DB_NAME_VAL="${DB_NAME:-campfire}"

if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
    pg_dump -U "$DB_USER_VAL" "$DB_NAME_VAL" 2>/dev/null | gzip > "$SNAPSHOT"; then
  size="$(du -h "$SNAPSHOT" | cut -f1)"
  echo "  ✓ 스냅샷 완료 ($size)"
else
  rm -f "$SNAPSHOT"
  echo "  ⚠ 스냅샷 실패 — 운영자가 직접 점검 필요. 배포는 계속 진행"
fi

# 오래된 스냅샷 정리 (최신 N개 유지)
ls -1t "$BACKUP_DIR"/db-*.sql.gz 2>/dev/null | tail -n "+$((KEEP_SNAPSHOTS+1))" | xargs -r rm -f
remaining="$(ls -1 "$BACKUP_DIR"/db-*.sql.gz 2>/dev/null | wc -l)"
echo "  ✓ 스냅샷 보관 ${remaining}개 (최대 ${KEEP_SNAPSHOTS})"
