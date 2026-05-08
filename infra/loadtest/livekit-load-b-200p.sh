#!/bin/bash
# 시나리오 B — 단일 강의 200명 한도 (10분)
# 1 publisher simulcast + 199 subscriber

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SCRIPT_DIR/.env.loadtest" ] && source "$SCRIPT_DIR/.env.loadtest"

ROOM="loadtest-b-200p"
DURATION="10m"

echo "=== 시나리오 B: 200명 단일 강의, $DURATION ==="
echo "Room: $ROOM"

lk perf load-test \
  --url "$LIVEKIT_URL" \
  --api-key "$LIVEKIT_API_KEY" \
  --api-secret "$LIVEKIT_API_SECRET" \
  --room "$ROOM" \
  --video-publishers 1 \
  --audio-publishers 1 \
  --subscribers 199 \
  --duration "$DURATION" \
  --num-per-second 20 \
  --layout 5x5 \
  --video-resolution medium
