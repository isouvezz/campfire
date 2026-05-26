#!/bin/bash
set -euo pipefail

# ============================================
# Campfire 배포 스크립트
# 사용법: ./deploy.sh <SERVER_IP>
# ============================================

SERVER_IP="${1:?사용법: ./deploy.sh <SERVER_IP>}"
SSH_USER="ubuntu"
REMOTE_DIR="/opt/campfire"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# --- 동시 실행 차단 (mkdir 기반 atomic lock) ---
# 두 deploy.sh가 같은 운영 호스트에 동시 적용되면 admin race로 health timeout +
# 자동 rollback 발생 (2026-05-08 사고, memory feedback_deploy_double_run).
# mkdir은 POSIX atomic이라 race 안전. 비정상 종료 시 LOCKDIR 잔존 → 사용자가 수동 정리.
LOCKDIR="/tmp/campfire-deploy.lock.d"
if mkdir "$LOCKDIR" 2>/dev/null; then
  # rm -rf: LOCKDIR 안에 pid 파일이 있어 rmdir은 항상 실패 → 정상 종료 후에도 stale lock 잔존.
  trap 'rm -rf "$LOCKDIR" 2>/dev/null' EXIT
  echo "$$" > "$LOCKDIR/pid"
else
  echo " ⚠ 다른 deploy.sh가 이미 진행 중입니다."
  echo "    lock=$LOCKDIR  pid=$(cat "$LOCKDIR/pid" 2>/dev/null || echo unknown)"
  echo "    종료될 때까지 대기하거나, 비정상 종료된 lock이면 수동 정리: rm -rf $LOCKDIR"
  exit 1
fi

# NO_CACHE=1로 호출 시 fresh build 강제. 기본은 layer cache 사용 (빠름).
# 캐시 사용으로 stale 의심 시: NO_CACHE=1 ./deploy.sh <IP>
BUILD_FLAGS=""
if [ "${NO_CACHE:-0}" = "1" ]; then
  BUILD_FLAGS="--no-cache"
  echo " ⚠ NO_CACHE=1 — 모든 layer 재빌드 (5~10분 예상)"
else
  echo " ℹ layer cache 사용 — 코드만 변경 시 2~3분, 의존성 변경 시 5~10분"
fi

echo "=========================================="
echo " Campfire Deploy → $SERVER_IP"
echo "=========================================="

# --- 1. cloud-init 완료 확인 (최대 60s, 기존 서버는 마커 없을 수 있음) ---
echo "[1/9] cloud-init 완료 확인..."
if ssh -o StrictHostKeyChecking=no "$SSH_USER@$SERVER_IP" \
    "timeout 60 bash -c 'until [ -f /opt/campfire/.cloud-init-done ]; do sleep 5; done'" 2>/dev/null; then
  echo "  ✓ cloud-init 완료"
else
  echo "  ⚠ cloud-init 마커 없음 — 기존 서버이거나 미프로비저닝. 진행"
fi

# --- 2. 프로젝트 전송 ---
echo "[2/9] 소스코드 전송..."
rsync -azP --delete \
  --exclude='node_modules' \
  --exclude='.next' \
  --exclude='dist' \
  --exclude='.turbo' \
  --exclude='.git' \
  --exclude='.env' \
  --exclude='.env.local' \
  --exclude='infra/terraform/.terraform' \
  --exclude='infra/terraform/terraform.tfstate*' \
  --exclude='infra/terraform/terraform.tfvars' \
  --exclude='.playwright-mcp' \
  --exclude='backups/' \
  --exclude='infra/nginx/ssl/' \
  --exclude='apps/web/public/uploads/' \
  --exclude='infra/prometheus/targets/*.json' \
  --exclude='.deploy/' \
  "$PROJECT_ROOT/" "$SSH_USER@$SERVER_IP:$REMOTE_DIR/"
echo "  ✓ 전송 완료"

# --- 3. 환경 변수 생성 ---
echo "[3/9] 환경 변수 생성..."
ssh "$SSH_USER@$SERVER_IP" bash <<'REMOTE_SCRIPT'
cd /opt/campfire/infra/docker

# .env이 없으면 자동 생성
if [ ! -f .env ] || grep -q "YOUR_SERVER_IP" .env; then
  SERVER_IP=$(curl -s http://169.254.169.254/opc/v1/vnics/ | grep -o '"publicIp":"[^"]*"' | head -1 | cut -d'"' -f4)
  DB_PASSWORD=$(openssl rand -base64 24 | tr -d '/+=')
  AUTH_SECRET=$(openssl rand -base64 32 | tr -d '/+=')
  LIVEKIT_API_KEY="campfire_$(openssl rand -hex 8)"
  LIVEKIT_API_SECRET=$(openssl rand -base64 32 | tr -d '/+=')
  GRAFANA_PASSWORD=$(openssl rand -base64 24 | tr -d '/+=')
  INTERNAL_SCHEDULER_TOKEN=$(openssl rand -hex 32)

  cat > .env <<EOF
APP_URL=${PUBLIC_APP_URL:-https://campfire.likelion.net}
DB_USER=campfire
DB_PASSWORD=$DB_PASSWORD
DB_NAME=campfire
AUTH_SECRET=$AUTH_SECRET
LIVEKIT_URL=wss://$SERVER_IP/livekit/
LIVEKIT_API_KEY=$LIVEKIT_API_KEY
LIVEKIT_API_SECRET=$LIVEKIT_API_SECRET
GRAFANA_PASSWORD=$GRAFANA_PASSWORD
INTERNAL_SCHEDULER_TOKEN=$INTERNAL_SCHEDULER_TOKEN
EOF

  echo "  ✓ 환경 변수 자동 생성 완료"
else
  echo "  ✓ 기존 환경 변수 사용"
  # 신규 시크릿 idempotent migration — 기존 .env에 누락된 키만 append.
  # 추가 시점에 컨테이너가 재시작되어야 적용됨 (compose up -d --wait가 step 5/7에서 처리).
  if ! grep -q "^GRAFANA_PASSWORD=" .env; then
    GRAFANA_PASSWORD=$(openssl rand -base64 24 | tr -d '/+=')
    echo "GRAFANA_PASSWORD=$GRAFANA_PASSWORD" >> .env
    echo "  ✓ GRAFANA_PASSWORD 추가 (신규 32자 random)"
  fi
  if ! grep -q "^INTERNAL_SCHEDULER_TOKEN=" .env; then
    INTERNAL_SCHEDULER_TOKEN=$(openssl rand -hex 32)
    echo "INTERNAL_SCHEDULER_TOKEN=$INTERNAL_SCHEDULER_TOKEN" >> .env
    echo "  ✓ INTERNAL_SCHEDULER_TOKEN 추가 (신규 64자 hex random)"
  fi
fi

# LiveKit 설정 파일 placeholder를 .env 값으로 매번 치환 (rsync로 덮어쓰여진 파일 idempotent 처리).
# Sprint 2 이후 livekit-server는 별 호스트에서 가동되므로 web-1의 livekit.yml은 사용 안 함.
# 하지만 파일 자체는 보존 (롤백 시 사용). placeholder 치환은 idempotent라 무해.
if [ -f livekit.yml ] && grep -q "LIVEKIT_API_SECRET_PLACEHOLDER" livekit.yml; then
  set -a; . ./.env; set +a
  sed -i "s/LIVEKIT_API_KEY/$LIVEKIT_API_KEY/g" livekit.yml
  sed -i "s/LIVEKIT_API_SECRET_PLACEHOLDER/$LIVEKIT_API_SECRET/g" livekit.yml
  echo "  ✓ livekit.yml placeholder 치환 완료"
fi

# nginx upstream livekit IP placeholder 치환 (Sprint 2+: livekit 별 호스트).
# LIVEKIT_PRIVATE_IPS (콤마 구분, multi-node) 우선. 없으면 LIVEKIT_PRIVATE_IP (단일 IP) fallback.
# upstream livekit_backend 블록의 `server __LIVEKIT_PRIVATE_IP__:7880;` 라인을 치환.
# 미설정 시 nginx 시작 실패 — 의도적 fail-fast으로 운영 누락 방지.
set -a; . ./.env; set +a
if grep -q "__LIVEKIT_PRIVATE_IP__" /opt/campfire/infra/nginx/nginx.conf; then
  if [ -n "${LIVEKIT_PRIVATE_IPS:-}" ]; then
    # 멀티 노드: "10.0.1.188,10.0.1.189" → "    server 10.0.1.188:7880;\n    server 10.0.1.189:7880;"
    UPSTREAM_LINES=$(echo "$LIVEKIT_PRIVATE_IPS" | tr ',' '\n' | awk 'NF{print "    server " $1 ":7880;"}')
    # placeholder 한 줄짜리를 multi-line upstream server 라인으로 교체
    awk -v r="$UPSTREAM_LINES" '/__LIVEKIT_PRIVATE_IP__/{print r; next}1' /opt/campfire/infra/nginx/nginx.conf > /tmp/nginx.conf.new && mv /tmp/nginx.conf.new /opt/campfire/infra/nginx/nginx.conf
    echo "  ✓ nginx.conf LIVEKIT_PRIVATE_IPS 치환 완료 ($LIVEKIT_PRIVATE_IPS)"
  elif [ -n "${LIVEKIT_PRIVATE_IP:-}" ]; then
    sed -i "s/__LIVEKIT_PRIVATE_IP__/$LIVEKIT_PRIVATE_IP/g" /opt/campfire/infra/nginx/nginx.conf
    echo "  ✓ nginx.conf LIVEKIT_PRIVATE_IP 치환 완료 ($LIVEKIT_PRIVATE_IP)"
  else
    echo "  ✗ .env에 LIVEKIT_PRIVATE_IP 또는 LIVEKIT_PRIVATE_IPS 미설정 — nginx /livekit/ proxy 실패 예상" >&2
    exit 1
  fi
fi
REMOTE_SCRIPT

# --- 3.5 사전 보존 (이미지 태그 + DB 스냅샷) ---
echo "[3.5/9] 롤백 대비 — 이전 이미지 태그 보존 + DB 스냅샷..."
ssh "$SSH_USER@$SERVER_IP" bash /opt/campfire/infra/scripts/pre-deploy.sh

# --- 3.6 compose 파일 + 외부 이미지 사전 검증 ---
# YAML/env 누락은 config --quiet으로, 외부 이미지 태그 누락은 pull --ignore-buildable로
# step 6(데이터 서비스 시작) 이전에 조기 감지. cadvisor v0.56.2 unpullable 같은 사고 재발 방지.
echo "[3.6/9] compose 검증 + 외부 이미지 사전 풀..."
ssh "$SSH_USER@$SERVER_IP" "cd /opt/campfire/infra/docker && docker compose -f docker-compose.prod.yml --env-file .env config --quiet"
# pull 실패해도 진행 — 호스트 캐시에 이미지가 이미 있으면 후속 단계가 동작.
# 캐시도 없으면 step 5(데이터 서비스) / step 7(전체 서비스)에서 image 누락으로 fail-fast.
# docker hub 일시 timeout으로 deploy 멈추는 사고(2026-05-08) 회피.
if ssh "$SSH_USER@$SERVER_IP" "set -eo pipefail; cd /opt/campfire/infra/docker && docker compose -f docker-compose.prod.yml --env-file .env pull --ignore-buildable 2>&1 | tail -5"; then
  echo "  ✓ compose 검증 + 외부 이미지 풀 완료"
else
  echo "  ⚠ pull 실패 (네트워크/rate limit) — 호스트 캐시로 진행."
  echo "    외부 이미지 누락 시 step 5/7에서 fail-fast."
fi

# --- 4. Docker 이미지 빌드 (로컬 + 전송) ---
# 운영 서버 2 vCPU(aarch64 Ampere)에서 빌드 시 CPU 100% → 서비스 응답 영향 + 빌드 느림.
# 로컬(arm64)에서 빌드 후 image를 압축 전송하는 방식으로 변경:
#   - arch 일치(둘 다 arm64)하므로 cross-build 불필요
#   - 서버 CPU 부담 0, 빌드 자체도 Mac 12-core가 훨씬 빠름
#   - OCI dir + rsync(--checksum): content-addressed blob 단위 전송, 바뀐 layer만 전송(REMOTE_IMG_DIR 영속)
# compose가 모든 service의 required env(GRAFANA_PASSWORD 등)를 검증하므로
# 서버 .env 전체를 ssh로 받아 임시 파일로 --env-file에 전달.
echo "[4/9] Docker 이미지 빌드 (로컬)..."
LOCAL_ENV="/tmp/campfire-deploy-env-$$"
LOCAL_DIR="/tmp/campfire-images"                 # docker save를 OCI 레이아웃으로 풀어둠. 매 배포 재생성
# 주의: line 11 REMOTE_DIR(=/opt/campfire, 소스 전송용)과 충돌 금지 → 별도 변수.
# 또한 [2/9] 소스 rsync --delete가 /opt/campfire 하위를 지우므로 .deploy/는 거기서 exclude됨.
REMOTE_IMG_DIR="/opt/campfire/.deploy/images"    # 서버 영속 — content-addressed blob 캐시(다음 배포 재사용)
# 임시 파일은 deploy 종료 시 자동 정리 (위 trap에 추가)
trap 'rm -rf "$LOCKDIR" 2>/dev/null; rm -f "$LOCAL_ENV" 2>/dev/null; rm -rf "$LOCAL_DIR" 2>/dev/null' EXIT
ssh "$SSH_USER@$SERVER_IP" "cat /opt/campfire/infra/docker/.env" > "$LOCAL_ENV"
chmod 600 "$LOCAL_ENV"
if ! grep -q '^APP_URL=' "$LOCAL_ENV" || ! grep -q '^LIVEKIT_URL=' "$LOCAL_ENV"; then
  echo " ✗ 서버 .env에서 APP_URL/LIVEKIT_URL 누락" >&2
  exit 1
fi
(
  cd "$PROJECT_ROOT/infra/docker"
  docker compose -f docker-compose.prod.yml --env-file "$LOCAL_ENV" build $BUILD_FLAGS web api admin
)
echo "  ✓ 로컬 빌드 완료 — save(OCI dir) + rsync 전송..."
# docker save tar는 매 실행 바이트가 달라(rsync 델타 무효) → OCI 레이아웃으로 풀어
# content-addressed blob(파일명=sha256) 단위로 rsync. 안 바뀐 layer는 --checksum으로 skip,
# 바뀐 app layer만 새 digest 파일로 전송. --delete로 옛 blob 정리(REMOTE_IMG_DIR 무한증가 방지).
rm -rf "$LOCAL_DIR" && mkdir -p "$LOCAL_DIR"
docker save docker-web:latest docker-api:latest docker-admin:latest | tar -x -C "$LOCAL_DIR"
DIR_SIZE=$(du -sh "$LOCAL_DIR" | cut -f1)
echo "  • 이미지 크기: $DIR_SIZE — rsync 시작(바뀐 layer blob만 전송)"
ssh "$SSH_USER@$SERVER_IP" "mkdir -p $REMOTE_IMG_DIR"
rsync -a --delete --checksum -z --stats -e ssh "$LOCAL_DIR/" "$SSH_USER@$SERVER_IP:$REMOTE_IMG_DIR/"
ssh "$SSH_USER@$SERVER_IP" "tar -c -C $REMOTE_IMG_DIR . | docker load"
echo "  ✓ 빌드 + 전송 완료"

# --- 5. 데이터 서비스 시작 (postgres, redis) ---
# Migration이 schema-app drift 위험을 차단해야 하므로 데이터 서비스만 먼저 띄우고,
# 그 위에서 migration → 나머지 서비스 시작 순으로 진행. 이렇게 하면 비핵심 서비스
# (cadvisor 등) 시작 실패가 schema 적용을 막지 않는다. ESCALATION #4 (2026-05-07) 대응.
echo "[5/9] 데이터 서비스 시작 (postgres, redis)..."
ssh "$SSH_USER@$SERVER_IP" "cd /opt/campfire/infra/docker && docker compose -f docker-compose.prod.yml --env-file .env up -d --wait postgres redis"
echo "  ✓ 데이터 서비스 healthy"

# --- 6. DB 마이그레이션 ---
# 주의: web/api 런타임 이미지엔 prisma CLI가 없음 (Next.js standalone가 .bin/prisma 제외).
# 따라서 별도 node:20-alpine 컨테이너에서 프로젝트 핀(6.x)을 사용.
# prisma 7.x는 schema의 url 필드를 reject하므로 명시적 6 핀 필수.
echo "[6/9] Prisma 마이그레이션..."
ssh "$SSH_USER@$SERVER_IP" bash <<'REMOTE_SCRIPT'
set -euo pipefail
cd /opt/campfire/infra/docker
source .env

# postgres 서비스의 docker network 자동 탐지 (compose project name 의존 회피)
NETWORK=$(docker inspect campfire-postgres --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' 2>/dev/null | head -1)
NETWORK="${NETWORK:-docker_default}"

# schema.prisma에 directUrl(env DIRECT_URL)이 있으므로 마이그레이션엔 DIRECT_URL이 필수.
# 현재는 컨테이너에 직결이라 DATABASE_URL과 동일. DB 분리 cutover 후엔 .env의 DIRECT_URL(managed PG 직결) 사용.
MIGRATE_URL="${DIRECT_URL:-postgresql://$DB_USER:$DB_PASSWORD@campfire-postgres:5432/$DB_NAME?schema=public}"
docker run --rm --network="$NETWORK" \
  -e DATABASE_URL="$MIGRATE_URL" \
  -e DIRECT_URL="$MIGRATE_URL" \
  -v /opt/campfire/prisma:/app/prisma \
  -w /app \
  node:20-alpine sh -c "npm i -g prisma@6 --no-audit --no-fund --silent && prisma migrate deploy"

echo "  ✓ 마이그레이션 완료"
REMOTE_SCRIPT

# --- 7. 전체 서비스 시작 ---
echo "[7/9] 전체 서비스 시작..."
ssh "$SSH_USER@$SERVER_IP" "cd /opt/campfire/infra/docker && docker compose -f docker-compose.prod.yml --env-file .env up -d"
echo "  ✓ 서비스 시작"

# --- 7.5 nginx upstream DNS 갱신 ---
# web/api/admin이 force-recreate되면 컨테이너 IP가 바뀌는데 nginx는 시작 시 DNS resolve를 캐시함.
# 명시적으로 nginx restart해야 새 upstream IP로 라우팅됨 (안 하면 502 발생).
echo "[7.5/9] nginx 재시작 (upstream DNS 갱신)..."
ssh "$SSH_USER@$SERVER_IP" "docker restart campfire-nginx" >/dev/null
echo "  ✓ nginx 재시작 완료"

# --- 8. Seed 데이터 ---
# 주의: db seed는 프로젝트의 tsx + prisma/seed.ts가 필요하므로 외부 컨테이너로 우회 어려움.
# web 컨테이너에서 npx prisma@6 db seed를 시도하지만 prisma CLI가 standalone에 없어 실패할 수 있음.
# 운영은 이미 데이터가 있어 무시되며, 신규 인스턴스에서만 수동 실행 필요.
echo "[8/9] 시드 데이터 확인..."
ssh "$SSH_USER@$SERVER_IP" bash <<'REMOTE_SCRIPT'
cd /opt/campfire/infra/docker
source .env

USER_COUNT=$(docker compose -f docker-compose.prod.yml exec -T postgres psql -U $DB_USER -d $DB_NAME -tAc "SELECT COUNT(*) FROM \"User\"" 2>/dev/null || echo "0")
if [ "$USER_COUNT" = "0" ] || [ -z "$USER_COUNT" ]; then
  docker compose -f docker-compose.prod.yml exec -T web npx prisma@6 db seed 2>/dev/null \
    || echo "  ⚠ 시드 실패 — 수동 실행 필요 (web 런타임에 prisma CLI 없음 한계)"
else
  echo "  ✓ 기존 데이터 존재 ($USER_COUNT명)"
fi
REMOTE_SCRIPT

# --- 9. health 검사 + 실패 시 자동 롤백 ---
# SKIP_MIGRATION_DRIFT_CHECK=1 환경변수를 서버 쉘에 전달 (외부 branch 작업이 prod DB에
# migration 먼저 적용한 상태에서 무관한 UI fix 긴급 배포할 때만 일회용).
echo "[9/9] health 검사..."
if ssh "$SSH_USER@$SERVER_IP" "SKIP_MIGRATION_DRIFT_CHECK=${SKIP_MIGRATION_DRIFT_CHECK:-0} bash /opt/campfire/infra/scripts/health-check.sh"; then
  echo "  ✓ health 통과"
else
  echo "  ✗ health 실패 → 자동 롤백 시도"
  ssh "$SSH_USER@$SERVER_IP" bash /opt/campfire/infra/scripts/rollback.sh
  echo ""
  echo "=========================================="
  echo " ⚠ 배포 실패 — 롤백 실행됨"
  echo "=========================================="
  echo " 사고 분석 후 fix → 재배포"
  exit 1
fi

# --- 8.5 디스크 정리 (3일 이전 build cache + dangling images 회수) ---
# 배경: NO_CACHE=1 빌드 누적으로 디스크 100% 도달한 사례 (session 16-26 / 2026-05-07).
# 매 배포 끝에 자동 정리해 운영 안정성 확보.
# - health 통과 후에만 실행 — 롤백 시점에는 이전 이미지 보존 필요(rollback 태그 등)
# - --filter 'until=72h'로 최근 3일 빌드 캐시는 보존(롤백 가능 범위)
# - dangling images만 prune (사용 중인 이미지는 미영향)
# - || true: prune 실패해도 deploy 결과에 영향 없음
echo "[+] 디스크 정리 (build cache 3일+ / dangling images)..."
ssh "$SSH_USER@$SERVER_IP" "docker builder prune -a -f --filter 'until=72h' 2>&1 | tail -2 && docker image prune -f 2>&1 | tail -2" || true
echo "  ✓ 정리 시도 완료"

# --- 완료 ---
echo ""
echo "=========================================="
echo " ✅ 배포 완료!"
echo "=========================================="
echo ""
echo " 접속: https://$SERVER_IP"
echo " SSH:  ssh ubuntu@$SERVER_IP"
echo " 로그: ssh ubuntu@$SERVER_IP 'cd /opt/campfire/infra/docker && docker compose -f docker-compose.prod.yml logs -f'"
echo ""
