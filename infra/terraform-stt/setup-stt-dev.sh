#!/bin/bash
set -euo pipefail

# ============================================================================
# Dev STT 호스트 셋업 (campfire-dev / 기존 콘솔생성 VM에 적용)
# 사용법: ./setup-stt-dev.sh [STT_VM_IP]   (기본 193.123.236.110)
#
# terraform-stt/cloud-init-stt.yml(=prod 청사진)을 "이미 떠있는 dev STT VM"에 dev 값으로
# 적용. terraform-create 대신 SSH 적용(VM은 세미님이 콘솔로 이미 생성, Docker 기설치).
# 시크릿은 .env.stt.dev(Vault 기입, gitignore)에서 주입. LiveKit과 무관(독립 데이터플레인).
#
# prod cloud-init과 차이:
#   - Docker 설치 생략(이미 있음), 패키지는 awscli/jq/netcat만 보강
#   - self-signed CN = campfire-stt.dev.projectlion.io (prod는 stt.campfire.likelion.net)
#   - iptables subnet = 10.0.0.0/24 (prod 10.0.1.0/24)
#   - 도메인/버킷/콜백 = dev 값
# ============================================================================

STT_IP="${1:-193.123.236.110}"
SSH_USER="${STT_SSH_USER:-ubuntu}"
SSH_KEY="${STT_SSH_KEY:-$HOME/.ssh/oci_campfire_dev}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ENVF="$SCRIPT_DIR/.env.stt.dev"
SSH=(ssh -i "$SSH_KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15)

# --- 0. .env.stt.dev 검증 + 로드 ---
[ -f "$ENVF" ] || { echo " ✗ $ENVF 없음. 'cp .env.stt.dev.example .env.stt.dev' 후 Vault 값 기입." >&2; exit 1; }
if grep -qE '^[A-Za-z_]+=<' "$ENVF"; then
  echo " ✗ .env.stt.dev에 미기입 placeholder(<...>) 잔존:" >&2
  grep -nE '^[A-Za-z_]+=<' "$ENVF" | sed 's/^/     /' >&2; exit 1
fi
set -a; . "$ENVF"; set +a
: "${DAGLO_API_KEY:?}"; : "${STT_CALLBACK_SECRET:?}"; : "${OCI_ACCESS_KEY:?}"; : "${OCI_SECRET_KEY:?}"
DAGLO_SERVER="${DAGLO_SERVER:-apis.daglo.ai}"
OCI_BUCKET="${OCI_BUCKET:-campfire-uploads-dev}"
OCI_NAMESPACE="${OCI_NAMESPACE:-cnjym6jpawby}"
OCI_REGION="${OCI_REGION:-ap-seoul-1}"
CAMPFIRE_API_URL="${CAMPFIRE_API_URL:-https://campfire.dev.projectlion.io}"
STT_DOMAIN="${STT_DOMAIN:-campfire-stt.dev.projectlion.io}"
STT_SUBNET="${STT_SUBNET:-10.0.0.0/24}"

echo "=========================================="
echo " Dev STT setup → $SSH_USER@$STT_IP"
echo " 도메인 https://$STT_DOMAIN | 버킷 $OCI_BUCKET | API $CAMPFIRE_API_URL"
echo "=========================================="

# --- 1. SSH + Docker 확인 ---
"${SSH[@]}" "$SSH_USER@$STT_IP" 'command -v docker >/dev/null && command -v openssl >/dev/null' \
  || { echo " ✗ STT VM 접속 실패 또는 docker/openssl 없음." >&2; exit 1; }
echo "[1/5] SSH + docker OK"

# --- 2. 로컬 스테이징 트리 구성 ---
echo "[2/5] 설정 파일 렌더링..."
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/opt" "$TMP/systemd"

# (정적) daglo compose base — 따옴표 heredoc(확장 금지)
cat > "$TMP/opt/daglo-vosk-server.base.yml" <<'BASE'
version: '3.5'
services:
  daglo-vosk-base:
    image: public.ecr.aws/d2o0f9y6/glob/daglo-vosk:0.0.6
    restart: unless-stopped
    env_file:
      - /opt/stt/.env
    environment:
      - WEBSOCKET_HOST=0.0.0.0
    volumes:
      - /opt/stt/conversations:/app/conversations
    networks:
      - stt-net
networks:
  stt-net:
    external: true
BASE

# (정적) docker-compose — daglo-1 상시 + daglo-2..4(profile scale) + nginx + 관측
cat > "$TMP/opt/docker-compose.yml" <<'COMPOSE'
version: '3.5'
services:
  daglo-vosk-server:
    extends:
      file: daglo-vosk-server.base.yml
      service: daglo-vosk-base
    container_name: daglo-vosk-server
    expose:
      - "2700"
    environment:
      - WEBSOCKET_PORT=2700
    labels:
      service: daglo-vosk-server-1

  daglo-vosk-server-2:
    extends:
      file: daglo-vosk-server.base.yml
      service: daglo-vosk-base
    container_name: daglo-vosk-server-2
    restart: "no"
    profiles: ["scale"]
    expose:
      - "2701"
    environment:
      - WEBSOCKET_PORT=2701
    labels:
      service: daglo-vosk-server-2

  daglo-vosk-server-3:
    extends:
      file: daglo-vosk-server.base.yml
      service: daglo-vosk-base
    container_name: daglo-vosk-server-3
    restart: "no"
    profiles: ["scale"]
    expose:
      - "2702"
    environment:
      - WEBSOCKET_PORT=2702
    labels:
      service: daglo-vosk-server-3

  daglo-vosk-server-4:
    extends:
      file: daglo-vosk-server.base.yml
      service: daglo-vosk-base
    container_name: daglo-vosk-server-4
    restart: "no"
    profiles: ["scale"]
    expose:
      - "2703"
    environment:
      - WEBSOCKET_PORT=2703
    labels:
      service: daglo-vosk-server-4

  nginx:
    image: nginx:1.27-alpine
    container_name: stt-nginx
    restart: unless-stopped
    ports:
      - "0.0.0.0:443:443"
    volumes:
      - /opt/stt/nginx.conf:/etc/nginx/nginx.conf:ro
      - /opt/stt/tls:/etc/nginx/tls:ro
    depends_on:
      - daglo-vosk-server
    networks:
      - stt-net

  node-exporter:
    image: prom/node-exporter:latest
    container_name: campfire-node-exporter
    restart: always
    network_mode: host
    pid: host
    volumes:
      - /:/host:ro,rslave
    command:
      - --path.rootfs=/host
      - --collector.filesystem.mount-points-exclude=^/(sys|proc|dev|host|etc|rootfs/var/lib/docker)($|/)
    logging:
      driver: json-file
      options:
        max-size: "5m"
        max-file: "2"

networks:
  stt-net:
    external: true
COMPOSE

# (정적) nginx.conf — WSS 종단 + /daglo-1..4. $변수 다수 → 따옴표 heredoc 필수
cat > "$TMP/opt/nginx.conf" <<'NGINX'
worker_processes auto;
events { worker_connections 4096; }
http {
  proxy_read_timeout 4h;
  proxy_send_timeout 4h;
  map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
  }
  upstream daglo-1 { server daglo-vosk-server:2700; }
  resolver 127.0.0.11 ipv6=off valid=10s;
  server {
    listen 443 ssl;
    server_name _;
    ssl_certificate     /etc/nginx/tls/cert.pem;
    ssl_certificate_key /etc/nginx/tls/key.pem;
    location = /healthz { access_log off; return 200 "ok\n"; }
    location /daglo-1 {
      rewrite ^/daglo-1/?(.*)$ /$1 break;
      proxy_pass http://daglo-1;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
    location /daglo-2 {
      set $daglo_up daglo-vosk-server-2:2701;
      rewrite ^/daglo-2/?(.*)$ /$1 break;
      proxy_pass http://$daglo_up;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
    location /daglo-3 {
      set $daglo_up daglo-vosk-server-3:2702;
      rewrite ^/daglo-3/?(.*)$ /$1 break;
      proxy_pass http://$daglo_up;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
    location /daglo-4 {
      set $daglo_up daglo-vosk-server-4:2703;
      rewrite ^/daglo-4/?(.*)$ /$1 break;
      proxy_pass http://$daglo_up;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
  }
}
NGINX

# (정적) uploader 스크립트 — cloud-init의 $$ 이스케이프를 단일 $로 환원
cat > "$TMP/opt/upload-stt-oci.sh" <<'UP'
#!/usr/bin/env bash
# STT 산출물(json/txt)을 스테이징 복사 후 OCI Object Storage(S3 호환)에 덮어쓰기 업로드.
set -uo pipefail
set -a
# shellcheck disable=SC1091
source /opt/stt/uploader.env
set +a
: "${STAGE_BASE:=/tmp/stt-stage}"
mkdir -p "$STAGE_BASE" "$(dirname "$LOG_FILE")"
log() { echo "[$(TZ=Asia/Seoul date +'%F %T')] $*" >> "$LOG_FILE"; }
log "=== stt-uploader start ==="
if [ ! -d "$SRC_BASE" ]; then
  log "SRC_BASE=$SRC_BASE 없음 — Daglo 아직 시작 안 함. skip."; exit 0
fi
today="$(TZ=Asia/Seoul date +%F)"
uploaded=0; failed=0
while IFS= read -r -d '' src; do
  rel="${src#"$SRC_BASE"/}"
  stage="$STAGE_BASE/$rel"
  mkdir -p "$(dirname "$stage")"
  if ! cp -p "$src" "$stage" 2>> "$LOG_FILE"; then
    log "COPY FAIL: $src"; failed=$((failed + 1)); continue
  fi
  key="$OCI_PREFIX/$rel"
  if aws s3 cp "$stage" "s3://$OCI_BUCKET/$key" \
       --endpoint-url "$OCI_ENDPOINT" --region "$OCI_REGION" >> "$LOG_FILE" 2>&1; then
    uploaded=$((uploaded + 1))
  else
    log "PUT FAIL: $key"; failed=$((failed + 1))
  fi
  rm -f "$stage"
done < <(find "$SRC_BASE" -type f \( -name '*.json' -o -name '*.txt' \) -print0)
log "uploaded=$uploaded failed=$failed (today KST=$today)"
while IFS= read -r -d '' old; do
  rm -f "$old" && log "PRUNED(old date): $old"
done < <(find "$SRC_BASE" -type f \( -name '*.json' -o -name '*.txt' \) ! -name "${today}_*" -print0 2>/dev/null)
find "$SRC_BASE" -mindepth 1 -type d -empty -delete 2>/dev/null || true
rm -rf "${STAGE_BASE:?}/"* 2>/dev/null || true
log "=== stt-uploader done ==="
UP

# autoscaler 스크립트 — 레포 원본 그대로 사용
cp "$SCRIPT_DIR/stt-autoscaler.sh" "$TMP/opt/stt-autoscaler.sh"

# (시크릿) env 파일 — 확장 필요(unquoted heredoc)
cat > "$TMP/opt/.env" <<ENV
DAGLO_SERVER=$DAGLO_SERVER
DAGLO_API_KEY=$DAGLO_API_KEY
CONVERSATION_SAVE_PATH=/app/conversations
PYTHONUNBUFFERED=1
TZ=Asia/Seoul
ENV

cat > "$TMP/opt/uploader.env" <<ENV
OCI_BUCKET=$OCI_BUCKET
OCI_NAMESPACE=$OCI_NAMESPACE
OCI_REGION=$OCI_REGION
OCI_ENDPOINT=https://$OCI_NAMESPACE.compat.objectstorage.$OCI_REGION.oraclecloud.com
OCI_PREFIX=stt
AWS_ACCESS_KEY_ID=$OCI_ACCESS_KEY
AWS_SECRET_ACCESS_KEY=$OCI_SECRET_KEY
AWS_DEFAULT_REGION=$OCI_REGION
SRC_BASE=/opt/stt/conversations
STAGE_BASE=/tmp/stt-stage
LOG_FILE=/var/log/stt-uploader/stt-uploader.log
ENV

cat > "$TMP/opt/autoscaler.env" <<ENV
CAMPFIRE_API_BASE=$CAMPFIRE_API_URL
STT_CALLBACK_SECRET=$STT_CALLBACK_SECRET
ENV

# systemd units (정적)
cat > "$TMP/systemd/stt-uploader-oci.service" <<'U'
[Unit]
Description=STT Uploader to OCI Object Storage (S3-compat)
After=network-online.target docker.service
Wants=network-online.target
[Service]
Type=oneshot
User=root
Group=root
ExecStart=/opt/stt/upload-stt-oci.sh
Nice=10
U
cat > "$TMP/systemd/stt-uploader-oci.timer" <<'U'
[Unit]
Description=Run stt-uploader-oci.service periodically (5min)
[Timer]
OnBootSec=60s
OnUnitActiveSec=5min
AccuracySec=1min
Unit=stt-uploader-oci.service
Persistent=true
[Install]
WantedBy=timers.target
U
cat > "$TMP/systemd/stt-autoscaler.service" <<'U'
[Unit]
Description=STT autoscaler reconciler (oneshot)
After=network-online.target docker.service
Wants=network-online.target
[Service]
Type=oneshot
User=root
Group=root
ExecStart=/opt/stt/stt-autoscaler.sh
Nice=10
U
cat > "$TMP/systemd/stt-autoscaler.timer" <<'U'
[Unit]
Description=Run stt-autoscaler periodically (15s)
[Timer]
OnBootSec=90s
OnUnitActiveSec=15s
AccuracySec=1s
Unit=stt-autoscaler.service
[Install]
WantedBy=timers.target
U

# --- 3. 전송 (tar 파이프) ---
echo "[3/5] 전송..."
tar -C "$TMP" -cf - . | "${SSH[@]}" "$SSH_USER@$STT_IP" 'rm -rf /tmp/stt-dev && mkdir -p /tmp/stt-dev && tar -C /tmp/stt-dev -xf -'

# --- 4. 원격 설치 (sudo) — 권한별 install + 인증서 + iptables + compose up + 타이머 ---
echo "[4/5] 원격 설치..."
"${SSH[@]}" "$SSH_USER@$STT_IP" "sudo bash -s -- '$STT_DOMAIN' '$STT_SUBNET'" <<'REMOTE'
set -euo pipefail
STT_DOMAIN="$1"; STT_SUBNET="$2"
mkdir -p /opt/stt/conversations /opt/stt/tls /var/log/stt-uploader /tmp/stt-stage
install -m 0644 /tmp/stt-dev/opt/daglo-vosk-server.base.yml /opt/stt/
install -m 0644 /tmp/stt-dev/opt/docker-compose.yml         /opt/stt/
install -m 0644 /tmp/stt-dev/opt/nginx.conf                 /opt/stt/
install -m 0755 /tmp/stt-dev/opt/upload-stt-oci.sh          /opt/stt/
install -m 0755 /tmp/stt-dev/opt/stt-autoscaler.sh          /opt/stt/
install -m 0600 /tmp/stt-dev/opt/.env                       /opt/stt/.env
install -m 0600 /tmp/stt-dev/opt/uploader.env               /opt/stt/
install -m 0600 /tmp/stt-dev/opt/autoscaler.env             /opt/stt/
install -m 0644 /tmp/stt-dev/systemd/stt-uploader-oci.service /etc/systemd/system/
install -m 0644 /tmp/stt-dev/systemd/stt-uploader-oci.timer   /etc/systemd/system/
install -m 0644 /tmp/stt-dev/systemd/stt-autoscaler.service   /etc/systemd/system/
install -m 0644 /tmp/stt-dev/systemd/stt-autoscaler.timer     /etc/systemd/system/
chown -R ubuntu:ubuntu /opt/stt/conversations
docker network create stt-net 2>/dev/null || true
# self-signed (dev CN) — 정식 인증서는 추후 certbot. 이미 있으면 보존.
if [ ! -f /opt/stt/tls/cert.pem ]; then
  openssl req -x509 -nodes -newkey rsa:2048 \
    -keyout /opt/stt/tls/key.pem -out /opt/stt/tls/cert.pem \
    -days 365 -subj "/CN=$STT_DOMAIN"
  chmod 600 /opt/stt/tls/key.pem
fi
# iptables: 관측 포트(9100/8080)는 dev subnet 내부만 (멱등)
iptables -C INPUT -p tcp --dport 9100 -s "$STT_SUBNET" -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport 9100 -s "$STT_SUBNET" -j ACCEPT
iptables -C INPUT -p tcp --dport 8080 -s "$STT_SUBNET" -j ACCEPT 2>/dev/null || iptables -I INPUT 6 -p tcp --dport 8080 -s "$STT_SUBNET" -j ACCEPT
command -v netfilter-persistent >/dev/null && netfilter-persistent save >/dev/null 2>&1 || true
cd /opt/stt && docker compose up -d
systemctl daemon-reload
systemctl enable --now stt-uploader-oci.timer
systemctl enable --now stt-autoscaler.timer
touch /opt/stt/.cloud-init-done
rm -rf /tmp/stt-dev
echo "  원격 설치 완료"
REMOTE

# --- 5. 헬스체크 ---
echo "[5/5] 헬스체크..."
sleep 3
"${SSH[@]}" "$SSH_USER@$STT_IP" 'curl -sk https://127.0.0.1/healthz || echo "(healthz 응답 없음 — 컨테이너 기동 확인 필요)"'
echo
echo "=========================================="
echo " ✅ Dev STT 셋업 완료"
echo "=========================================="
echo " 도메인: https://$STT_DOMAIN/daglo-1  (DNS는 이미 연결됨)"
echo " 정식 TLS: ssh $SSH_USER@$STT_IP 후  sudo certbot --nginx -d $STT_DOMAIN  (인바운드 80/443 NSG 필요)"
echo " 컨테이너: ssh $SSH_USER@$STT_IP 'cd /opt/stt && docker compose ps'"
echo " app .env.dev: STT_DAGLO_POOL=[{\"id\":\"daglo-1\",\"url\":\"wss://$STT_DOMAIN/daglo-1\",\"maxSlots\":3}]"
