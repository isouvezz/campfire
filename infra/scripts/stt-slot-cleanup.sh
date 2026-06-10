#!/bin/bash
# STT 슬롯/배정 일별 정리 — 고아 슬롯 누수 안전망.
#
# 왜: releaseSlot()은 LiveKit `room_finished` webhook + `/stt/upload-complete` 에서만
# 호출된다. 그래서 ① 부하테스트 룸(LiveKit webhook 안 거침) ② 비정상 종료
# ③ 코스의 daglo 이동(failover/sticky 재배정) 시, 같은 코스가 옛 daglo 슬롯에 남아
# stt:slots 에 고아 슬롯이 누적된다 → 풀이 실제보다 일찍 POOL_FULL.
#
# 무엇: 매일 KST 04:00(= UTC 19:00, 강의 0 시간대)에 STT의 ephemeral state
#   (stt:slots:* / stt:assignment:* / stt:segment-seq:*) 를 비워 초기화한다.
#   - 활성 WS는 무해 — slot SET 삭제는 진행 중 전사에 영향 없고, 재연결 시 sticky/풀이 재배정.
#   - 풀 정의(stt:pool)는 보존 — 다음 STT 사용 시 env(STT_DAGLO_POOL)로 자동 재seed.
#
# crontab (web 호스트, 시스템 TZ=UTC 기준):
#   0 19 * * * /opt/campfire/infra/scripts/stt-slot-cleanup.sh >> /var/log/campfire-stt-cleanup.log 2>&1
#   # UTC 19:00 = KST 04:00. (backup 0 18 UTC / cleanup-old-logs 이후)
#
# 수동 실행: bash infra/scripts/stt-slot-cleanup.sh
set -euo pipefail

REDIS_CONTAINER="${REDIS_CONTAINER:-campfire-redis}"
rc() { docker exec "$REDIS_CONTAINER" redis-cli "$@"; }
log() { echo "[$(TZ=Asia/Seoul date '+%F %T %Z')] stt-slot-cleanup: $*"; }

log "start (container=$REDIS_CONTAINER)"
total=0
for pat in 'stt:slots:*' 'stt:assignment:*' 'stt:segment-seq:*'; do
  # KEYS 대신 --scan (블로킹 회피). 결과를 배열로 받아 있으면 일괄 DEL.
  mapfile -t keys < <(rc --scan --pattern "$pat" 2>/dev/null || true)
  if [ "${#keys[@]}" -gt 0 ] && [ -n "${keys[0]}" ]; then
    rc DEL "${keys[@]}" >/dev/null
    log "cleared ${#keys[@]} ($pat)"
    total=$((total + ${#keys[@]}))
  else
    log "0 ($pat)"
  fi
done
log "done — total $total keys cleared (stt:pool 보존)"
