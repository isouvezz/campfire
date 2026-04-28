#!/bin/bash
# 직전 배포로 롤백 — pre-deploy.sh가 보존한 :rollback 태그를 :latest로 복원하고 컨테이너 재시작.
# 운영 서버에서 직접 실행. DB는 자동 복원하지 않음 (RUNBOOK_ROLLBACK 참조).
set -euo pipefail

COMPOSE_DIR="${COMPOSE_DIR:-/opt/campfire/infra/docker}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env}"
SERVICES=(web api admin)

cd "$COMPOSE_DIR"
PROJECT_NAME="$(basename "$COMPOSE_DIR")"

echo "=========================================="
echo " 롤백 시작 (project=$PROJECT_NAME)"
echo "=========================================="

# 1. 모든 서비스에 대해 :rollback 이미지가 있는지 사전 확인
missing=()
for svc in "${SERVICES[@]}"; do
  if ! docker image inspect "${PROJECT_NAME}-${svc}:rollback" >/dev/null 2>&1; then
    missing+=("$svc")
  fi
done
if [ "${#missing[@]}" -gt 0 ]; then
  echo "✗ rollback 이미지 누락: ${missing[*]}"
  echo "  pre-deploy.sh가 실행되지 않았거나 최초 배포 직후입니다."
  echo "  수동 복원: 이전 git 커밋 체크아웃 후 deploy.sh 재실행"
  exit 1
fi

# 2. 현재 :latest를 :rollback-failed로 보존 (사고 분석용), :rollback을 :latest로 복원
echo "[1/3] 이미지 태그 교체"
for svc in "${SERVICES[@]}"; do
  docker tag "${PROJECT_NAME}-${svc}:latest" "${PROJECT_NAME}-${svc}:rollback-failed" 2>/dev/null || true
  docker tag "${PROJECT_NAME}-${svc}:rollback" "${PROJECT_NAME}-${svc}:latest"
  echo "  ✓ $svc: rollback → latest"
done

# 3. 컨테이너 재생성 (이전 이미지로)
echo "[2/3] 컨테이너 재생성"
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --force-recreate "${SERVICES[@]}"

# 4. health 확인
echo "[3/3] health 확인"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if "$SCRIPT_DIR/health-check.sh"; then
  echo ""
  echo "=========================================="
  echo " ✅ 롤백 완료"
  echo "=========================================="
  echo " 사고 이미지는 ${PROJECT_NAME}-{web,api,admin}:rollback-failed 태그로 보존됨"
else
  echo ""
  echo "=========================================="
  echo " ⚠ 롤백했으나 health 검사 실패"
  echo "=========================================="
  echo " 추가 조사 필요. RUNBOOK_ROLLBACK 참조"
  exit 1
fi
