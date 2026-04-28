#!/bin/bash
# 일일 PostgreSQL 백업 → OCI Object Storage (S3 호환 엔드포인트).
# cron으로 실행. 멱등. 호스트에 aws CLI 미설치 — docker amazon/aws-cli 이미지 사용.
#
# 필요한 환경변수 (.env.production에 정의):
#   OCI_STORAGE_NAMESPACE, OCI_STORAGE_BUCKET, OCI_STORAGE_REGION,
#   OCI_STORAGE_ACCESS_KEY, OCI_STORAGE_SECRET_KEY,
#   DB_USER, DB_NAME
#
# 옵션 환경변수:
#   BACKUP_PREFIX=db-backup            # 객체 키 prefix
#   RETAIN_DAYS=30                     # 일 단위 보관 (이전은 OCI에 stay, 본 스크립트는 안 지움)
#   LOCAL_KEEP=3                       # 호스트 임시 파일 보관 개수 (디스크 절약)

set -euo pipefail

COMPOSE_DIR="${COMPOSE_DIR:-/opt/campfire/infra/docker}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env}"
TMP_DIR="${TMP_DIR:-/opt/campfire/backups/oci-staging}"
BACKUP_PREFIX="${BACKUP_PREFIX:-db-backup}"
LOCAL_KEEP="${LOCAL_KEEP:-3}"

cd "$COMPOSE_DIR"
set -a; . "$ENV_FILE"; set +a

# 필수 환경변수 검증
required=(OCI_STORAGE_NAMESPACE OCI_STORAGE_BUCKET OCI_STORAGE_REGION OCI_STORAGE_ACCESS_KEY OCI_STORAGE_SECRET_KEY)
for v in "${required[@]}"; do
  if [ -z "${!v:-}" ]; then
    echo "✗ $v 미설정 — RUNBOOK_BACKUP 참조해 .env.production에 추가 필요"
    exit 2
  fi
done

DB_USER_VAL="${DB_USER:-campfire}"
DB_NAME_VAL="${DB_NAME:-campfire}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
DATE_KEY="$(date -u +%Y/%m/%d)"
FILENAME="${BACKUP_PREFIX}-${TS}.sql.gz"

mkdir -p "$TMP_DIR"
LOCAL_PATH="$TMP_DIR/$FILENAME"

echo "[backup-to-oci] pg_dump → $LOCAL_PATH"
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_dump -U "$DB_USER_VAL" "$DB_NAME_VAL" | gzip > "$LOCAL_PATH"
SIZE="$(du -h "$LOCAL_PATH" | cut -f1)"
echo "  ✓ 생성 완료 ($SIZE)"

# OCI Object Storage = S3 호환. endpoint와 region을 명시.
OCI_ENDPOINT="https://${OCI_STORAGE_NAMESPACE}.compat.objectstorage.${OCI_STORAGE_REGION}.oraclecloud.com"
OBJECT_KEY="campfire/db/${DATE_KEY}/${FILENAME}"

echo "[backup-to-oci] 업로드 → s3://${OCI_STORAGE_BUCKET}/${OBJECT_KEY}"
# OCI Object Storage S3-compat은 aws-cli 2.x가 강제하는 X-Amz-Sdk-Checksum 헤더 미지원.
# AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED로 PUT 시 checksum 헤더 생략 (Content-Length 정상화).
docker run --rm \
  -e AWS_ACCESS_KEY_ID="$OCI_STORAGE_ACCESS_KEY" \
  -e AWS_SECRET_ACCESS_KEY="$OCI_STORAGE_SECRET_KEY" \
  -e AWS_DEFAULT_REGION="$OCI_STORAGE_REGION" \
  -e AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED \
  -e AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED \
  -v "$LOCAL_PATH:/tmp/$FILENAME:ro" \
  amazon/aws-cli:latest \
  s3 cp "/tmp/$FILENAME" "s3://${OCI_STORAGE_BUCKET}/${OBJECT_KEY}" \
  --endpoint-url "$OCI_ENDPOINT"

echo "  ✓ 업로드 완료"

# 호스트 임시 파일 정리 (디스크 절약 — 호스트 디스크는 80% 사용 중)
ls -1t "$TMP_DIR"/${BACKUP_PREFIX}-*.sql.gz 2>/dev/null | tail -n "+$((LOCAL_KEEP+1))" | xargs -r rm -f
remaining="$(ls -1 "$TMP_DIR"/${BACKUP_PREFIX}-*.sql.gz 2>/dev/null | wc -l)"
echo "[backup-to-oci] 호스트 보관 ${remaining}개 (최대 ${LOCAL_KEEP})"

echo "[backup-to-oci] 완료 — ${OBJECT_KEY}"
