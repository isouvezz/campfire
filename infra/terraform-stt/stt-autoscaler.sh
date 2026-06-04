#!/usr/bin/env bash
# STT 자동 증설 리코실러.
# Campfire API 희망상태를 폴링해 docker compose 컨테이너를 수렴시킨다.
# 환경변수(/opt/stt/autoscaler.env): CAMPFIRE_API_BASE, STT_CALLBACK_SECRET
# 이 파일은 cloud-init이 /opt/stt/stt-autoscaler.sh 로 인라인 배포하는 미러본.
set -euo pipefail

ENV_FILE=/opt/stt/autoscaler.env
# shellcheck source=/dev/null
[ -f "$ENV_FILE" ] && source "$ENV_FILE"

API_BASE="${CAMPFIRE_API_BASE:?CAMPFIRE_API_BASE required}"
SECRET="${STT_CALLBACK_SECRET:?STT_CALLBACK_SECRET required}"
COMPOSE_DIR=/opt/stt

# daglo id -> compose service 매핑.
svc_for() {
  case "$1" in
    daglo-1) echo "daglo-vosk-server" ;;
    daglo-2) echo "daglo-vosk-server-2" ;;
    daglo-3) echo "daglo-vosk-server-3" ;;
    daglo-4) echo "daglo-vosk-server-4" ;;
    *) return 1 ;;
  esac
}
# daglo id -> WS 포트.
port_for() {
  case "$1" in
    daglo-1) echo 2700 ;; daglo-2) echo 2701 ;;
    daglo-3) echo 2702 ;; daglo-4) echo 2703 ;;
    *) return 1 ;;
  esac
}

# verifyCallbackSignature 호환: sha256(secret:body) hex.
sign() { printf '%s' "${SECRET}:$1" | sha256sum | awk '{print $1}'; }

api_post() { # $1=path $2=body
  local sig; sig="$(sign "$2")"
  # -k: campfire_api_url이 IP(자체서명/도메인 불일치 인증서)일 수 있어 TLS 검증 우회.
  # 이 인프라의 기존 선례(infra/scripts/health-check.sh: curl -ksS)와 동일.
  # 페이로드 무결성/인증은 HMAC 서명(x-stt-signature)이 담당.
  curl -fskS -X POST "${API_BASE}$1" \
    -H "content-type: application/json" -H "x-stt-signature: ${sig}" \
    --data "$2" --max-time 10
}

# 1) 희망상태 조회
RESP="$(api_post /api/v1/stt/scale-target '{}')" || { echo "scale-target 호출 실패"; exit 0; }
ENABLED="$(echo "$RESP" | jq -r '.data.enabled')"
if [ "$ENABLED" != "true" ]; then echo "autoscale disabled — no-op"; exit 0; fi
mapfile -t WANT < <(echo "$RESP" | jq -r '.data.running[]?')
if [ "${#WANT[@]}" -eq 0 ]; then echo "running 비어있음 — no-op"; exit 0; fi

# 2) 수렴 — 희망에 있는 건 up, 없는 건(베이스 제외) 활성 슬롯 0일 때만 stop
ALL_IDS=(daglo-1 daglo-2 daglo-3 daglo-4)
declare -A WANTED; for id in "${WANT[@]}"; do WANTED[$id]=1; done

STATUS_ITEMS=()
for id in "${ALL_IDS[@]}"; do
  svc="$(svc_for "$id")" || continue
  port="$(port_for "$id")"
  running=false
  docker inspect -f '{{.State.Running}}' "$svc" 2>/dev/null | grep -q true && running=true
  if [ "${WANTED[$id]:-0}" = "1" ]; then
    if [ "$running" != true ]; then
      echo "start $svc"; (cd "$COMPOSE_DIR" && docker compose up -d "$svc")
    fi
    # WS 포트 헬스 — daglo 이미지(무수정)에 nc가 없을 수 있으므로 컨테이너 내부가 아니라
    # 호스트에서 stt-net 상의 컨테이너 IP로 직접 TCP 확인(호스트는 user-defined bridge 도달 가능).
    ip="$(docker inspect -f '{{.NetworkSettings.Networks.stt-net.IPAddress}}' "$svc" 2>/dev/null || true)"
    if [ -n "$ip" ] && nc -z -w2 "$ip" "$port" 2>/dev/null; then
      STATUS_ITEMS+=("{\"dagloId\":\"$id\",\"status\":\"up\"}")
    else
      STATUS_ITEMS+=("{\"dagloId\":\"$id\",\"status\":\"down\"}")
    fi
  else
    # 베이스(daglo-1)는 절대 중지 안 함
    if [ "$id" != "daglo-1" ] && [ "$running" = true ]; then
      echo "stop $svc (희망 집합 밖)"; (cd "$COMPOSE_DIR" && docker compose stop "$svc")
    fi
    STATUS_ITEMS+=("{\"dagloId\":\"$id\",\"status\":\"down\"}")
  fi
done

# 3) 상태 보고
BODY="{\"statuses\":[$(IFS=,; echo "${STATUS_ITEMS[*]}")]}"
api_post /api/v1/stt/scale-status "$BODY" >/dev/null || echo "scale-status 보고 실패"
echo "reconcile done — want=${WANT[*]}"
