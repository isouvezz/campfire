#!/bin/bash
# 시나리오 E — 24h soak (메모리 leak 검증)
# 시나리오 A (50명) 24시간 연속.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SCRIPT_DIR/.env.loadtest" ] && source "$SCRIPT_DIR/.env.loadtest"

ROOM="loadtest-e-soak"
DURATION="24h"

echo "=== 시나리오 E: 50명 강의 24h soak ==="
echo "Background로 실행 권장: nohup ./soak-24h.sh > soak.log 2>&1 &"
echo "결과: prometheus에서 'process_resident_memory_bytes{job=\"livekit\"}' 시계열 관찰"
echo

lk perf load-test \
  --url "$LIVEKIT_URL" \
  --api-key "$LIVEKIT_API_KEY" \
  --api-secret "$LIVEKIT_API_SECRET" \
  --room "$ROOM" \
  --video-publishers 1 \
  --audio-publishers 1 \
  --subscribers 49 \
  --duration "$DURATION" \
  --num-per-second 5 \
  --layout speaker \
  --video-resolution medium
