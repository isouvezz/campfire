#!/bin/bash
# 시나리오 A — baseline 50명 단일 강의 (5분)
# 1 publisher (video+audio simulcast) + 49 subscriber

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SCRIPT_DIR/.env.loadtest" ] && source "$SCRIPT_DIR/.env.loadtest"

ROOM="loadtest-a-baseline"
DURATION="5m"

echo "=== 시나리오 A: 50명 단일 강의, $DURATION ==="
echo "Room: $ROOM"
echo "URL: $LIVEKIT_URL"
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
  --num-per-second 10 \
  --layout speaker \
  --video-resolution medium
