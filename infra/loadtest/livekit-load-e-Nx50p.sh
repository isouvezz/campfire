#!/bin/bash
# 시나리오 E — N룸 × 50 publisher (모두 카메라 ON, 룸 내에서만 서로 봄)
#
# 운영 시나리오 가정: "모두 카메라 ON" 의무, selective subscription 없는 풀구독 패턴.
# 단계적 ramp로 livekit-1 (16 OCPU) 한계 지점 측정.
#
# 사용법:
#   ./livekit-load-e-Nx50p.sh 5        # 5룸 × 50명 = 250명
#   ./livekit-load-e-Nx50p.sh 10       # 10룸 × 50명 = 500명
#   ./livekit-load-e-Nx50p.sh 20 5m    # 20룸 × 50명, 5분
#
# 룸 이름은 'class-loadtest-N' 형식 → 사용자가 https://<host>/c/loadtest-N/video 로 시각 확인 가능.
# (사전 작업: prisma/seed-loadtest-classes.ts 로 Class + Enrollment 등록 필요)

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SCRIPT_DIR/.env.loadtest" ] && source "$SCRIPT_DIR/.env.loadtest"

N_ROOMS="${1:-10}"
DURATION="${2:-10m}"
PUBLISHERS_PER_ROOM="${PUBLISHERS_PER_ROOM:-50}"

if ! [[ "$N_ROOMS" =~ ^[0-9]+$ ]] || [ "$N_ROOMS" -lt 1 ] || [ "$N_ROOMS" -gt 50 ]; then
  echo "ERROR: N_ROOMS must be 1..50 (got: $N_ROOMS)" >&2
  exit 1
fi

TOTAL=$((N_ROOMS * PUBLISHERS_PER_ROOM))
echo "=== 시나리오 E: ${N_ROOMS}룸 × ${PUBLISHERS_PER_ROOM}명 = ${TOTAL}명, ${DURATION} ==="
echo "    각 룸: 50명 모두 publisher (카메라 ON), 룸 내에서 서로 subscribe"
echo "    룸 이름: class-loadtest-1 .. class-loadtest-${N_ROOMS}"
echo ""

# Grafana annotation: 부하 시작 마킹 (선택)
if [ -n "${GRAFANA_API_TOKEN:-}" ] && [ -n "${GRAFANA_URL:-}" ]; then
  START_MS=$(($(date +%s) * 1000))
  curl -s -X POST "${GRAFANA_URL}/api/annotations" \
    -H "Authorization: Bearer ${GRAFANA_API_TOKEN}" \
    -H "Content-Type: application/json" \
    -d "{\"text\":\"loadtest-E-${N_ROOMS}x${PUBLISHERS_PER_ROOM}-start\",\"time\":${START_MS},\"tags\":[\"loadtest\",\"E\"]}" \
    >/dev/null || echo "(annotation 실패 — 계속 진행)"
fi

pids=()
for i in $(seq 1 "$N_ROOMS"); do
  ROOM="class-loadtest-$i"
  LOG="loadtest-e-${N_ROOMS}rooms-$i.log"
  echo "Starting $ROOM (log: $LOG) ..."

  lk perf load-test \
    --url "$LIVEKIT_URL" \
    --api-key "$LIVEKIT_API_KEY" \
    --api-secret "$LIVEKIT_API_SECRET" \
    --room "$ROOM" \
    --video-publishers "$PUBLISHERS_PER_ROOM" \
    --audio-publishers "$PUBLISHERS_PER_ROOM" \
    --subscribers 0 \
    --duration "$DURATION" \
    --num-per-second 10 \
    --layout grid \
    --video-resolution medium \
    > "$LOG" 2>&1 &
  pids+=($!)
  sleep 1
done

echo ""
echo "${N_ROOMS}개 룸 모두 시작됨. PIDs: ${pids[*]}"
echo "총 ${TOTAL} publisher 카메라 ON, ${DURATION} 동안 유지"
echo ""
echo "모니터링:"
echo "  - Grafana:    ${GRAFANA_URL:-https://152.70.246.166/grafana/d/livekit-cluster}"
echo "  - admin:      ${WEB_URL:-https://152.70.246.166}/admin/monitoring"
echo "  - 시각확인:   ${WEB_URL:-https://152.70.246.166}/c/loadtest-1/video (1~${N_ROOMS}까지 룸별)"
echo ""
echo "종료 대기 중..."

for pid in "${pids[@]}"; do
  wait "$pid" || echo "(pid $pid exited non-zero)"
done

echo ""
echo "=== 모든 룸 종료. 로그 요약 ==="
for i in $(seq 1 "$N_ROOMS"); do
  LOG="loadtest-e-${N_ROOMS}rooms-$i.log"
  echo "--- $LOG (마지막 5줄) ---"
  tail -5 "$LOG" 2>/dev/null || echo "(로그 없음)"
done

# Grafana annotation: 종료 마킹
if [ -n "${GRAFANA_API_TOKEN:-}" ] && [ -n "${GRAFANA_URL:-}" ]; then
  END_MS=$(($(date +%s) * 1000))
  curl -s -X POST "${GRAFANA_URL}/api/annotations" \
    -H "Authorization: Bearer ${GRAFANA_API_TOKEN}" \
    -H "Content-Type: application/json" \
    -d "{\"text\":\"loadtest-E-${N_ROOMS}x${PUBLISHERS_PER_ROOM}-end\",\"time\":${END_MS},\"tags\":[\"loadtest\",\"E\"]}" \
    >/dev/null || true
fi

echo ""
echo "=== 시나리오 E (${N_ROOMS}룸 × ${PUBLISHERS_PER_ROOM}명) 완료 ==="
