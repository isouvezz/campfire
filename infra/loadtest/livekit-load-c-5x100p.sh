#!/bin/bash
# 시나리오 C — 5강의 × 100명 동시 분산 (10분)
# 5 룸 병렬, 각 1 publisher + 99 subscriber

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SCRIPT_DIR/.env.loadtest" ] && source "$SCRIPT_DIR/.env.loadtest"

DURATION="10m"

echo "=== 시나리오 C: 5강의 × 100명, $DURATION ==="

# 5개 백그라운드 + wait
pids=()
for i in 1 2 3 4 5; do
  ROOM="loadtest-c-room-$i"
  echo "Starting $ROOM..."
  lk perf load-test \
    --url "$LIVEKIT_URL" \
    --api-key "$LIVEKIT_API_KEY" \
    --api-secret "$LIVEKIT_API_SECRET" \
    --room "$ROOM" \
    --video-publishers 1 \
    --audio-publishers 1 \
    --subscribers 99 \
    --duration "$DURATION" \
    --num-per-second 15 \
    --layout speaker \
    --video-resolution medium \
    > "loadtest-c-$i.log" 2>&1 &
  pids+=($!)
  sleep 2  # 각 룸 startup stagger
done

echo "All 5 rooms started. PIDs: ${pids[*]}"
echo "Logs: loadtest-c-1.log .. loadtest-c-5.log"
echo "Waiting for completion..."

for pid in "${pids[@]}"; do
  wait "$pid"
done

echo "=== 모든 룸 종료. 결과 요약 ==="
for i in 1 2 3 4 5; do
  echo "--- room-$i (마지막 5줄) ---"
  tail -5 "loadtest-c-$i.log"
done
