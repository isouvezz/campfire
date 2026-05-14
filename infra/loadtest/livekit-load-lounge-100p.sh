#!/bin/bash
# 시나리오 E — 라운지 100명 동시 입장 (5분)
# 라운지는 모든 참여자가 publisher (양방향 audio) + DataChannel 위치 브로드캐스트.
# SFU egress/CPU + audio mesh 부담 측정.
# 합격 기준: SFU CPU < 70%, 평균 latency < 200ms, 패킷 손실 < 1%
# spec: docs/superpowers/specs/2026-05-12-lounge-spatial-audio-design.md §9 traffic guard

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SCRIPT_DIR/.env.loadtest" ] && source "$SCRIPT_DIR/.env.loadtest"

ROOM="class-loadtest-lounge"
DURATION="5m"

echo "=== 시나리오 E: 라운지 100명 동시, $DURATION ==="
echo "Room: $ROOM"
echo "URL: $LIVEKIT_URL"
echo ""
echo "측정 목표:"
echo "  - SFU CPU < 70%"
echo "  - 평균 RTT latency < 200ms"
echo "  - 패킷 손실 < 1%"
echo "  - 시나리오 B (200p 강의) 대비 audio mesh 추가 부담 확인"
echo ""

lk perf load-test \
  --url "$LIVEKIT_URL" \
  --api-key "$LIVEKIT_API_KEY" \
  --api-secret "$LIVEKIT_API_SECRET" \
  --room "$ROOM" \
  --video-publishers 100 \
  --audio-publishers 100 \
  --subscribers 0 \
  --duration "$DURATION" \
  --num-per-second 5 \
  --video-resolution low

echo ""
echo "=== 완료. Prometheus 확인: ==="
echo "  livekit_room_participants{room=\"$ROOM\"}"
echo "  livekit_egress_active"
echo "  node_load1"
echo "  campfire_lounge_room_participants{class_id=\"loadtest\"}"
