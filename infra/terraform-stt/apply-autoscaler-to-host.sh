#!/usr/bin/env bash
# 기존 STT 호스트에 자동 증설 인프라를 무중단 수동 반영한다.
# cloud-init은 metadata lifecycle ignore라 terraform apply로는 기존 호스트에 안 들어가므로
# 이 스크립트로 cloud-init이 작성할 정본 파일들을 추출해 호스트에 올리고 활성화한다.
#
# 하는 일(기존 daglo-1/nginx/모니터링은 건드리지 않음):
#   - /opt/stt/docker-compose.yml      ← cloud-init 인라인 정본(daglo-2..4 extends+profile 포함)
#   - /opt/stt/nginx.conf              ← resolver + daglo-2..4 변수 proxy_pass
#   - /opt/stt/stt-autoscaler.sh       ← 리코실러 스크립트(repo 원본)
#   - /opt/stt/autoscaler.env          ← CAMPFIRE_API_BASE + STT_CALLBACK_SECRET (런타임 주입)
#   - /etc/systemd/system/stt-autoscaler.{service,timer}
#   그 후: docker compose up -d (profile 'scale'라 daglo-2..4는 미가동), nginx 재시작(설정 reload),
#         타이머 enable. STT_AUTOSCALE_ENABLED가 아직 false면 리코실러는 no-op이라 안전.
#
# 사용:
#   STT_CALLBACK_SECRET='<웹서버 .env의 STT_CALLBACK_SECRET과 동일 값>' \
#     bash infra/terraform-stt/apply-autoscaler-to-host.sh <STT_HOST_IP>
# 선택 env: CAMPFIRE_API_BASE(기본 https://152.70.246.166), SSH_USER(기본 ubuntu)
set -euo pipefail

HOST="${1:-}"
SSH_USER="${SSH_USER:-ubuntu}"
CAMPFIRE_API_BASE="${CAMPFIRE_API_BASE:-https://152.70.246.166}"

if [ -z "$HOST" ]; then
  echo "사용법: STT_CALLBACK_SECRET=... bash $0 <STT_HOST_IP>" >&2
  echo "  STT 호스트 IP: cd infra/terraform-stt && terraform output stt_public_ips" >&2
  exit 1
fi
if [ -z "${STT_CALLBACK_SECRET:-}" ]; then
  echo "ERROR: STT_CALLBACK_SECRET 환경변수가 필요합니다(웹서버 .env의 값과 동일해야 함)." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLOUD_INIT="$SCRIPT_DIR/cloud-init-stt.yml"
RECONCILER="$SCRIPT_DIR/stt-autoscaler.sh"
[ -f "$CLOUD_INIT" ] || { echo "cloud-init-stt.yml 없음: $CLOUD_INIT" >&2; exit 1; }
[ -f "$RECONCILER" ] || { echo "stt-autoscaler.sh 없음: $RECONCILER" >&2; exit 1; }

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

# 1) cloud-init에서 정적 정본 파일 추출(보간 토큰 없는 것만).
python3 - "$CLOUD_INIT" "$STAGE" <<'PY'
import sys, yaml, os
cloud, stage = sys.argv[1], sys.argv[2]
doc = yaml.safe_load(open(cloud))
wf = {f['path']: f.get('content', '') for f in doc['write_files']}
mapping = {
  '/opt/stt/docker-compose.yml': 'docker-compose.yml',
  '/opt/stt/nginx.conf': 'nginx.conf',
  '/etc/systemd/system/stt-autoscaler.service': 'stt-autoscaler.service',
  '/etc/systemd/system/stt-autoscaler.timer': 'stt-autoscaler.timer',
}
for path, name in mapping.items():
    content = wf[path]
    assert '${' not in content.replace('$${', ''), f"{path}에 미예상 보간 토큰"
    open(os.path.join(stage, name), 'w').write(content)
print("추출 완료:", ", ".join(mapping.values()))
PY

# 2) 리코실러 스크립트 + autoscaler.env 준비.
cp "$RECONCILER" "$STAGE/stt-autoscaler.sh"
chmod 0755 "$STAGE/stt-autoscaler.sh"
cat > "$STAGE/autoscaler.env" <<EOF
# 리코실러가 폴링할 Campfire API base + scale 엔드포인트 HMAC 시크릿(웹서버와 동일).
CAMPFIRE_API_BASE=${CAMPFIRE_API_BASE}
STT_CALLBACK_SECRET=${STT_CALLBACK_SECRET}
EOF
chmod 0600 "$STAGE/autoscaler.env"

echo "=== 반영 대상: ${SSH_USER}@${HOST} ==="
echo "  /opt/stt/{docker-compose.yml,nginx.conf,stt-autoscaler.sh,autoscaler.env}"
echo "  /etc/systemd/system/stt-autoscaler.{service,timer}"
echo "  CAMPFIRE_API_BASE=${CAMPFIRE_API_BASE}  (STT_CALLBACK_SECRET은 마스킹)"
read -r -p "진행할까요? [y/N] " ans
[ "$ans" = "y" ] || { echo "중단."; exit 0; }

# 3) 파일 전송(/opt/stt, /etc/systemd는 root 소유 → sudo rsync).
RSYNC_SUDO=(rsync -az -e ssh --rsync-path="sudo rsync")
"${RSYNC_SUDO[@]}" \
  "$STAGE/docker-compose.yml" "$STAGE/nginx.conf" \
  "$STAGE/stt-autoscaler.sh" "$STAGE/autoscaler.env" \
  "${SSH_USER}@${HOST}:/opt/stt/"
"${RSYNC_SUDO[@]}" \
  "$STAGE/stt-autoscaler.service" "$STAGE/stt-autoscaler.timer" \
  "${SSH_USER}@${HOST}:/etc/systemd/system/"

# 4) 권한 보정 + 활성화. daglo-2..4는 profile 'scale'라 up -d로 안 뜸. nginx만 재시작해 설정 reload.
ssh "${SSH_USER}@${HOST}" 'sudo bash -s' <<'REMOTE'
set -euo pipefail
sudo chmod 0755 /opt/stt/stt-autoscaler.sh
sudo chmod 0600 /opt/stt/autoscaler.env
cd /opt/stt
sudo docker compose up -d            # daglo-1/nginx/모니터링 유지, daglo-2..4 정의만 등록(미가동)
sudo docker restart stt-nginx        # 새 nginx.conf(resolver/daglo-2..4) reload
sudo systemctl daemon-reload
sudo systemctl enable --now stt-autoscaler.timer
echo "--- 상태 ---"
sudo systemctl status --no-pager stt-autoscaler.timer | head -4 || true
sudo docker ps --format '  {{.Names}}: {{.Status}}'
echo "--- 리코실러 1회 로그(now no-op 기대: autoscale disabled) ---"
sudo systemctl start stt-autoscaler.service || true
sudo journalctl -u stt-autoscaler.service -n 8 --no-pager || true
REMOTE

echo ""
echo "✅ 반영 완료. STT_AUTOSCALE_ENABLED=true 전이라면 리코실러는 'autoscale disabled — no-op' 로그가 정상."
