#!/bin/bash
# 화상 강의 자동 녹화 도입 컷오프 — OCI bucket의 recordings/ prefix 객체 일괄 삭제.
# spec 2026-05-06-auto-recording 의 정책: 기존 수동 녹화 이력 말소, 새 강의부터 DB 기록.
#
# 사용법:
#   DRY=1 bash cutoff-recordings.sh   # 미리보기 (기본)
#   DRY=0 bash cutoff-recordings.sh   # 실제 삭제
#
# 운영 서버에서 실행하거나 OCI cli가 설치된 호스트에서 실행. .env에서 자격증명 로드.

set -euo pipefail

DRY="${DRY:-1}"
ENV_FILE="${ENV_FILE:-/opt/campfire/infra/docker/.env}"

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: env file not found at $ENV_FILE — set ENV_FILE=path"
  exit 1
fi

# .env에서 OCI 자격증명 로드 (export 없이 source)
set -a
. "$ENV_FILE"
set +a

: "${OCI_STORAGE_NAMESPACE:?OCI_STORAGE_NAMESPACE not set}"
: "${OCI_STORAGE_REGION:?OCI_STORAGE_REGION not set}"
: "${OCI_STORAGE_ACCESS_KEY:?OCI_STORAGE_ACCESS_KEY not set}"
: "${OCI_STORAGE_SECRET_KEY:?OCI_STORAGE_SECRET_KEY not set}"
: "${OCI_STORAGE_BUCKET:?OCI_STORAGE_BUCKET not set}"

ENDPOINT="https://${OCI_STORAGE_NAMESPACE}.compat.objectstorage.${OCI_STORAGE_REGION}.oraclecloud.com"
PREFIX="recordings/"

echo "=========================================="
echo " Recording cutoff — bucket: $OCI_STORAGE_BUCKET"
echo " endpoint: $ENDPOINT"
echo " prefix: $PREFIX"
echo " mode: $([ "$DRY" = "1" ] && echo "DRY-RUN" || echo "DELETE")"
echo "=========================================="

if ! command -v aws >/dev/null 2>&1; then
  echo "ERROR: aws cli 필요. apt/brew install awscli"
  exit 1
fi

export AWS_ACCESS_KEY_ID="$OCI_STORAGE_ACCESS_KEY"
export AWS_SECRET_ACCESS_KEY="$OCI_STORAGE_SECRET_KEY"
export AWS_DEFAULT_REGION="$OCI_STORAGE_REGION"

# 1. 객체 listing
TMP=$(mktemp)
trap "rm -f $TMP" EXIT

aws s3api list-objects-v2 \
  --endpoint-url "$ENDPOINT" \
  --bucket "$OCI_STORAGE_BUCKET" \
  --prefix "$PREFIX" \
  --query 'Contents[].Key' \
  --output text 2>/dev/null | tr '\t' '\n' > "$TMP" || true

COUNT=$(wc -l < "$TMP" | tr -d ' ')
if [ "$COUNT" = "0" ] || [ ! -s "$TMP" ]; then
  echo "  → 삭제 대상 0건. 종료."
  exit 0
fi

echo "  → 삭제 대상 $COUNT 건"
echo "  --- 처음 10건 ---"
head -10 "$TMP" | sed 's/^/    /'
echo "  -----------------"

if [ "$DRY" = "1" ]; then
  echo "  ※ DRY-RUN — 실제 삭제 안 함. 실 삭제는 DRY=0으로 재실행"
  exit 0
fi

# 2. 실 삭제 — 한 건씩 (delete-objects 일괄도 가능하나 OCI compat 안정성 고려 1건씩)
DELETED=0
FAILED=0
while IFS= read -r KEY; do
  [ -z "$KEY" ] && continue
  if aws s3api delete-object --endpoint-url "$ENDPOINT" --bucket "$OCI_STORAGE_BUCKET" --key "$KEY" >/dev/null 2>&1; then
    DELETED=$((DELETED + 1))
    [ $((DELETED % 10)) = 0 ] && echo "    삭제 진행: $DELETED / $COUNT"
  else
    FAILED=$((FAILED + 1))
    echo "    [FAIL] $KEY"
  fi
done < "$TMP"

echo "=========================================="
echo " 완료 — 삭제 $DELETED / 실패 $FAILED / 전체 $COUNT"
echo "=========================================="
