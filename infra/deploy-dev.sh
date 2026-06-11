#!/bin/bash
set -euo pipefail

# ============================================================================
# Campfire DEV 배포 스크립트 (campfire-dev 컴파트먼트 / app VM)
# 사용법: ./deploy-dev.sh [APP_VM_IP]   (기본 132.226.227.138)
#
# prod deploy.sh의 검증된 로직(atomic lock · 이미지 델타전송 · 롤백 · health-check)을
# 가져오되, dev 차이를 반영해 "다시 짠" 스크립트. deploy.sh(Review Gate)는 건드리지 않는다.
#
# prod와의 핵심 차이:
#   1) App VM이 amd64(E4) → 로컬 맥(arm64)에서 DOCKER_DEFAULT_PLATFORM=linux/amd64 크로스빌드
#   2) 시크릿 자동생성 안 함 → 로컬 .env.dev(Vault 값 기입)를 서버 infra/docker/.env로 업로드
#      (LIVEKIT 키 등은 app·livekit·egress 3곳 동일해야 하므로 단일 출처 필수)
#   3) LiveKit NLB 직결 → nginx /livekit/ 프록시 없음. dev nginx 설정을 overlay
#   4) 코어 서비스만 기동(pgbouncer/redis/web/api/admin/nginx). 모니터링은 WITH_MONITORING=1
#   5) 공용 managed PG(10.0.30.186) — CA 인증서(dbsystem.pub) 사전 배치 필요
# ============================================================================

SERVER_IP="${1:-132.226.227.138}"
SSH_USER="${DEV_SSH_USER:-ubuntu}"
REMOTE_DIR="/opt/campfire"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
COMPOSE="docker-compose.prod.yml"   # 서비스 정의는 prod compose 재사용(서비스 부분집합만 기동)

# dev에서 기본 기동할 코어 서비스. 모니터링 스택 제외(app VM E4 2 OCPU 절약 + dev nginx에
# grafana/prometheus location이 없어 불필요). WITH_MONITORING=1이면 전체.
CORE_SERVICES="pgbouncer redis web api admin nginx grafana prometheus"

# --- 동시 실행 차단 (prod와 별도 lock — 같은 머신에서 prod/dev 동시 배포 허용) ---
LOCKDIR="/tmp/campfire-deploy-dev.lock.d"
if mkdir "$LOCKDIR" 2>/dev/null; then
  trap 'rm -rf "$LOCKDIR" 2>/dev/null' EXIT
  echo "$$" > "$LOCKDIR/pid"
else
  echo " ⚠ 다른 deploy-dev.sh 진행 중 (lock=$LOCKDIR pid=$(cat "$LOCKDIR/pid" 2>/dev/null || echo ?))"
  echo "    비정상 종료된 lock이면: rm -rf $LOCKDIR"
  exit 1
fi

# --- amd64 크로스빌드 강제 (BLOCKER #1) ---
# App VM은 amd64. 로컬 맥(arm64)에서 빌드한 이미지를 그대로 올리면 안 뜬다.
# Docker Desktop은 QEMU/Rosetta로 amd64 에뮬레이션 빌드를 지원.
export DOCKER_DEFAULT_PLATFORM=linux/amd64
if ! docker buildx version >/dev/null 2>&1; then
  echo " ✗ docker buildx 필요(amd64 크로스빌드). Docker Desktop 최신 버전 필요." >&2
  exit 1
fi
echo " ℹ 크로스빌드 타깃: linux/amd64 (App VM E4)"

BUILD_FLAGS=""
[ "${NO_CACHE:-0}" = "1" ] && BUILD_FLAGS="--no-cache" && echo " ⚠ NO_CACHE=1 — 전체 재빌드"

[ "${WITH_MONITORING:-0}" = "1" ] && CORE_SERVICES="" && echo " ℹ WITH_MONITORING=1 — 전체 서비스 기동"

echo "=========================================="
echo " Campfire DEV Deploy → $SERVER_IP ($SSH_USER)"
echo " 도메인: https://campfire.dev.projectlion.io"
echo "=========================================="

# --- 0. 로컬 .env.dev 검증 ---
LOCAL_ENV_DEV="$PROJECT_ROOT/.env.dev"
if [ ! -f "$LOCAL_ENV_DEV" ]; then
  echo " ✗ $LOCAL_ENV_DEV 없음. 'cp .env.dev.example .env.dev' 후 Vault 값 기입." >&2
  exit 1
fi
if grep -q '<vault:' "$LOCAL_ENV_DEV"; then
  echo " ✗ .env.dev에 미기입 <vault:...> placeholder가 남아있음:" >&2
  grep -n '<vault:' "$LOCAL_ENV_DEV" | sed 's/^/     /' >&2
  exit 1
fi
for k in APP_URL DIRECT_URL LIVEKIT_API_KEY PG_HOST DB_PASSWORD; do
  grep -q "^$k=" "$LOCAL_ENV_DEV" || { echo " ✗ .env.dev에 $k 누락" >&2; exit 1; }
done
echo " ✓ .env.dev 검증 통과"

# --- 1. SSH 연결 확인 ---
echo "[1/9] SSH 연결 확인..."
if ! ssh -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 "$SSH_USER@$SERVER_IP" 'echo ok' >/dev/null 2>&1; then
  echo " ✗ SSH 접속 실패 ($SSH_USER@$SERVER_IP). 키 등록/유저(ubuntu vs opc) 확인." >&2
  exit 1
fi
# 부트스트랩(Docker/디렉터리) 확인 — 콘솔 생성 VM은 미프로비저닝일 수 있음
ssh "$SSH_USER@$SERVER_IP" 'command -v docker >/dev/null && [ -d /opt/campfire ]' \
  || { echo " ✗ App VM 미부트스트랩(docker 또는 /opt/campfire 없음). 런북 §2.1 부트스트랩 먼저." >&2; exit 1; }
echo "  ✓ SSH + 부트스트랩 OK"

# --- 2. 소스코드 전송 ---
# infra/docker/prometheus.yml은 dev 서버에서 손수정 유지(원격 livekit/stt node-exporter 프록시 잡
# + role 라벨). repo 버전은 prod 템플릿이라 rsync로 덮으면 dev 모니터링 분류가 깨져 제외한다.
echo "[2/9] 소스코드 전송..."
rsync -azP --delete \
  --exclude='node_modules' --exclude='.next' --exclude='dist' --exclude='.turbo' \
  --exclude='.git' --exclude='apps/mobile/' --exclude='apps/desktop/' --exclude='.claude/' \
  --exclude='.env' --exclude='.env.local' --exclude='.env.dev' \
  --exclude='infra/terraform/.terraform' --exclude='infra/terraform/terraform.tfstate*' \
  --exclude='infra/terraform/terraform.tfvars' --exclude='.playwright-mcp' --exclude='backups/' \
  --exclude='infra/nginx/ssl/' --exclude='apps/web/public/uploads/' \
  --exclude='infra/prometheus/targets/*.json' --exclude='.deploy/' \
  --exclude='infra/docker/prometheus.yml' \
  "$PROJECT_ROOT/" "$SSH_USER@$SERVER_IP:$REMOTE_DIR/"
echo "  ✓ 전송 완료"

# --- 3. .env 업로드 + dev nginx overlay + CA 인증서 확인 ---
echo "[3/9] dev 설정 적용..."
# 3a. .env.dev → 서버 infra/docker/.env (자동생성 안 함, 단일 출처)
scp -q "$LOCAL_ENV_DEV" "$SSH_USER@$SERVER_IP:$REMOTE_DIR/infra/docker/.env"
# 3b. dev nginx 설정을 canonical 경로에 overlay (prod 파일은 레포에 그대로 둠)
ssh "$SSH_USER@$SERVER_IP" bash <<'REMOTE_SCRIPT'
set -euo pipefail
cd /opt/campfire/infra/nginx
cp -f nginx.dev.conf nginx.conf
cp -f campfire-locations.dev.inc campfire-locations.inc
echo "  ✓ dev nginx 설정 overlay (campfire.dev.projectlion.io, /livekit/ 제거)"
# 3c. managed PG CA 인증서 확인 (verify-full 필수)
if [ ! -f /opt/campfire/infra/docker/pgbouncer/dbsystem_dev.pub ]; then
  echo "  ✗ pgbouncer/dbsystem_dev.pub 없음 — dev PG CA 인증서를 먼저 배치하세요." >&2
  echo "    (OCI 콘솔 Managed DB → CA cert → infra/docker/pgbouncer/dbsystem_dev.pub)" >&2
  exit 1
fi
echo "  ✓ PG CA 인증서 확인"
REMOTE_SCRIPT

# --- 3.5 롤백 대비 (이미지 태그 + DB 스냅샷) ---
echo "[3.5/9] 롤백 대비 스냅샷..."
ssh "$SSH_USER@$SERVER_IP" bash /opt/campfire/infra/scripts/pre-deploy.sh || echo "  ⚠ pre-deploy 스킵(최초 배포일 수 있음)"

# --- 3.6 compose 검증 + 외부 이미지 풀 ---
echo "[3.6/9] compose 검증 + 외부 이미지 풀..."
ssh "$SSH_USER@$SERVER_IP" "cd $REMOTE_DIR/infra/docker && docker compose -f $COMPOSE --env-file .env config --quiet"
ssh "$SSH_USER@$SERVER_IP" "set -eo pipefail; cd $REMOTE_DIR/infra/docker && docker compose -f $COMPOSE --env-file .env pull --ignore-buildable 2>&1 | tail -5" \
  || echo "  ⚠ pull 실패 — 호스트 캐시로 진행"

# --- 4. amd64 이미지 빌드(로컬) + 델타 전송 ---
echo "[4/9] Docker 이미지 빌드 (로컬, linux/amd64)..."
LOCAL_ENV="/tmp/campfire-dev-env-$$"
LOCAL_DIR="/tmp/campfire-dev-images"
REMOTE_IMG_DIR="/opt/campfire/.deploy/images"
trap 'rm -rf "$LOCKDIR" 2>/dev/null; rm -f "$LOCAL_ENV" 2>/dev/null; rm -rf "$LOCAL_DIR" 2>/dev/null' EXIT
cp "$LOCAL_ENV_DEV" "$LOCAL_ENV"; chmod 600 "$LOCAL_ENV"
(
  cd "$PROJECT_ROOT/infra/docker"
  docker compose -f "$COMPOSE" --env-file "$LOCAL_ENV" build $BUILD_FLAGS web api admin
)
echo "  ✓ 빌드 완료 — save(OCI dir) + rsync 전송..."
rm -rf "$LOCAL_DIR" && mkdir -p "$LOCAL_DIR"
docker save docker-web:latest docker-api:latest docker-admin:latest | tar -x -C "$LOCAL_DIR"
echo "  • 이미지 크기: $(du -sh "$LOCAL_DIR" | cut -f1) — rsync(바뀐 blob만)"
ssh "$SSH_USER@$SERVER_IP" "mkdir -p $REMOTE_IMG_DIR"
rsync -a --delete --checksum -z --stats -e ssh "$LOCAL_DIR/" "$SSH_USER@$SERVER_IP:$REMOTE_IMG_DIR/"
ssh "$SSH_USER@$SERVER_IP" "tar -c -C $REMOTE_IMG_DIR . | docker load"
echo "  ✓ 전송 완료"

# --- 5. redis 먼저 기동 ---
echo "[5/9] redis 기동..."
ssh "$SSH_USER@$SERVER_IP" "cd $REMOTE_DIR/infra/docker && docker compose -f $COMPOSE --env-file .env up -d --wait redis"

# --- 6. Prisma 마이그레이션 (DIRECT_URL → 공용 managed PG 직결, pgbouncer 우회) ---
echo "[6/9] Prisma 마이그레이션..."
ssh "$SSH_USER@$SERVER_IP" bash <<'REMOTE_SCRIPT'
set -euo pipefail
cd /opt/campfire/infra/docker
source .env
: "${DIRECT_URL:?DIRECT_URL 필수}"
docker run --rm --network host \
  -e DATABASE_URL="$DIRECT_URL" -e DIRECT_URL="$DIRECT_URL" \
  -v /opt/campfire/prisma:/app/prisma \
  -v /opt/campfire/infra/docker/pgbouncer/dbsystem_dev.pub:/opt/campfire/infra/docker/pgbouncer/dbsystem_dev.pub:ro \
  -w /app node:20-alpine sh -c "npm i -g prisma@6 --no-audit --no-fund --silent && prisma migrate deploy"
echo "  ✓ 마이그레이션 완료"
REMOTE_SCRIPT

# --- 7. 서비스 기동 (코어만, 또는 WITH_MONITORING=1이면 전체) ---
echo "[7/9] 서비스 기동 (${CORE_SERVICES:-전체})..."
ssh "$SSH_USER@$SERVER_IP" "cd $REMOTE_DIR/infra/docker && docker compose -f $COMPOSE --env-file .env up -d $CORE_SERVICES"
ssh "$SSH_USER@$SERVER_IP" "docker restart campfire-nginx" >/dev/null
echo "  ✓ 기동 + nginx 재시작"

# --- 8. health 검사 + 실패 시 자동 롤백 ---
echo "[8/9] health 검사..."
if ssh "$SSH_USER@$SERVER_IP" "SKIP_MIGRATION_DRIFT_CHECK=${SKIP_MIGRATION_DRIFT_CHECK:-0} bash /opt/campfire/infra/scripts/health-check.sh"; then
  echo "  ✓ health 통과"
else
  echo "  ✗ health 실패 → 자동 롤백"
  ssh "$SSH_USER@$SERVER_IP" bash /opt/campfire/infra/scripts/rollback.sh || true
  echo " ⚠ DEV 배포 실패 — 롤백 시도됨"; exit 1
fi

# --- 9. 디스크 정리 ---
echo "[9/9] 디스크 정리..."
ssh "$SSH_USER@$SERVER_IP" "docker builder prune -a -f --filter 'until=72h' 2>&1 | tail -1 && docker image prune -f 2>&1 | tail -1" || true

echo ""
echo "=========================================="
echo " ✅ DEV 배포 완료!"
echo "=========================================="
echo " 접속: https://campfire.dev.projectlion.io"
echo " SSH:  ssh $SSH_USER@$SERVER_IP"
echo " TLS 최초 발급(아직이면): sudo certbot --nginx --cert-name campfire-dev -d campfire.dev.projectlion.io"
echo " 로그: ssh $SSH_USER@$SERVER_IP 'cd /opt/campfire/infra/docker && docker compose -f $COMPOSE logs -f $CORE_SERVICES'"
echo ""
