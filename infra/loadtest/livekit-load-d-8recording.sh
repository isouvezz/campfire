#!/bin/bash
# 시나리오 D — 8건 동시 녹화 (10분)
#
# LiveKit room name이 'class-{classId}' 패턴이면 token route가 createRoom에 egress 옵션 부여.
# 본 스크립트는 운영 비활성 강의 ID 8개로 룸 이름 만듬 — 자동 녹화가 트리거됨.
# 실제로는 publisher 1명만 있어 녹화 시작.
#
# ⚠ 종료 후 OCI bucket에 8 mp4 파일 + DB Recording row 8건 생성됨.
# 사용자 검증 후 admin /recordings에서 삭제 권장.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SCRIPT_DIR/.env.loadtest" ] && source "$SCRIPT_DIR/.env.loadtest"

DURATION="10m"

# 운영 cls-* 클래스 중 비활성 7개 + loadtest-recording (token route는 'class-' prefix 인지)
# class-{ID} 형태로 룸 이름 만들면 token route가 자동 녹화 옵션 createRoom 호출.
CLASS_IDS=(
  "loadtest-rec-1"
  "loadtest-rec-2"
  "loadtest-rec-3"
  "loadtest-rec-4"
  "loadtest-rec-5"
  "loadtest-rec-6"
  "loadtest-rec-7"
  "loadtest-rec-8"
)

echo "=== 시나리오 D: 8건 동시 녹화, $DURATION ==="
echo "⚠ 종료 후 admin /recordings에서 loadtest-rec-* row 정리 권장"
echo

pids=()
for cid in "${CLASS_IDS[@]}"; do
  ROOM="class-$cid"
  echo "Starting recording room: $ROOM"
  lk perf load-test \
    --url "$LIVEKIT_URL" \
    --api-key "$LIVEKIT_API_KEY" \
    --api-secret "$LIVEKIT_API_SECRET" \
    --room "$ROOM" \
    --video-publishers 1 \
    --audio-publishers 1 \
    --subscribers 0 \
    --duration "$DURATION" \
    --num-per-second 5 \
    --video-resolution low \
    > "loadtest-d-${cid}.log" 2>&1 &
  pids+=($!)
  sleep 1
done

echo "All 8 recording rooms started. Monitoring egress capacity..."
echo
echo "별 터미널에서: ssh ubuntu@146.56.163.144 'watch \"docker logs campfire-egress 2>&1 | grep -E active|tail -10\"'"
echo

for pid in "${pids[@]}"; do
  wait "$pid"
done

echo "=== 모든 룸 종료. egress가 mp4 finalize + S3 upload 진행 중 (수십 초) ==="
echo "검증: ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -tAc \"SELECT egress_id, status, file_size_bytes FROM recordings WHERE room_name LIKE %class-loadtest-rec-% ORDER BY started_at DESC LIMIT 10\"'"
