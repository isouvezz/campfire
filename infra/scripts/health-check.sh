#!/bin/bash
# 배포 후 핵심 컨테이너 health 확인. 실패 시 비제로 종료.
# 운영 서버에서 실행. 멱등.
set -euo pipefail

COMPOSE_DIR="${COMPOSE_DIR:-/opt/campfire/infra/docker}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env}"
TIMEOUT_SECS="${TIMEOUT_SECS:-90}"
INTERVAL_SECS="${INTERVAL_SECS:-5}"

cd "$COMPOSE_DIR"

# 1. 컨테이너 status — critical과 non-critical 분리
#    critical: 사용자 트래픽 직접 영향 (실패 시 health 실패 + 자동 롤백)
#    optional: 관측/알림/녹화 — 실패해도 사용자 영향 없으므로 경고만
# Sprint 1·2 (egress·livekit 호스트 분리) 후 메인 web-1에는 egress/livekit 없음.
# 두 서비스는 별 호스트 monitoring(prometheus role 라벨)으로 별도 alert.
# DB는 managed PG로 분리(2026-05-26) → postgres 컨테이너 없음. 앱은 pgbouncer 경유.
critical=(redis pgbouncer web api admin nginx)
optional=(prometheus grafana alertmanager loki promtail)

echo "[health] 컨테이너 상태 확인 (critical=${#critical[@]}, optional=${#optional[@]})"
deadline=$(( $(date +%s) + TIMEOUT_SECS ))
ps_output=""
while :; do
  ps_output="$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps --format '{{.Service}} {{.State}}')"
  bad=()
  for svc in "${critical[@]}"; do
    # 레플리카(web 등)는 여러 행 → 모든 인스턴스가 running이어야 통과.
    # 행이 없으면(미존재) 또는 running 아닌 행이 하나라도 있으면 실패.
    states="$(echo "$ps_output" | awk -v s="$svc" '$1==s {print $2}')"
    if [ -z "$states" ] || printf '%s\n' "$states" | grep -qvx 'running'; then
      bad+=("$svc=$(printf '%s' "${states:-missing}" | tr '\n' ',')")
    fi
  done
  if [ "${#bad[@]}" -eq 0 ]; then
    echo "  ✓ critical 컨테이너 모두 running"
    break
  fi
  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "  ✗ critical 타임아웃: ${bad[*]}"
    exit 1
  fi
  sleep "$INTERVAL_SECS"
done

# optional은 경고만
for svc in "${optional[@]}"; do
  state="$(echo "$ps_output" | awk -v s="$svc" '$1==s {print $2}')"
  if [ "$state" != "running" ]; then
    echo "  ⚠ optional $svc=${state:-missing} — 사용자 영향 없으나 점검 필요"
  fi
done

# 2. API /health 엔드포인트 — 컨테이너 시작 직후엔 Next.js 컴파일 + redis 연결 등으로
#    응답까지 시간이 걸리므로 컨테이너 status와 동일한 타임아웃 내 재시도.
echo "[health] API /health"
api_deadline=$(( $(date +%s) + TIMEOUT_SECS ))
api_ok=0
while :; do
  if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T api \
      sh -c 'wget -qO- -T 5 http://localhost:3001/health' >/dev/null 2>&1; then
    api_ok=1
    break
  fi
  if [ "$(date +%s)" -ge "$api_deadline" ]; then
    break
  fi
  sleep "$INTERVAL_SECS"
done
if [ "$api_ok" = "1" ]; then
  echo "  ✓ API 200"
else
  echo "  ✗ API /health 타임아웃 (${TIMEOUT_SECS}s)"
  exit 1
fi

# 3. Web — 컨테이너 내부 localhost:3000은 Next.js standalone 바인딩 특성상 거부됨.
#    nginx 경유 https://localhost로 end-to-end 확인 (학생이 실제로 거치는 경로).
echo "[health] Web (nginx 경유)"
code="$(curl -ksS -o /dev/null -w '%{http_code}' --max-time 10 https://localhost/ || echo 000)"
case "$code" in
  2*|3*) echo "  ✓ Web $code" ;;
  *)     echo "  ✗ Web https://localhost 응답 비정상: $code"; exit 1 ;;
esac

# 4. DB 연결 — managed PG 분리(2026-05-26) 이후 postgres 컨테이너 없음. 앱은 pgbouncer 경유.
#    이전엔 exec -T postgres 로 검사해 dev엔 없는 컨테이너라 항상 실패 → 멀쩡한 배포가 거짓 롤백됐다.
#    pgbouncer 리스너(컨테이너 내부 5432)에 pg_isready 핑으로 교체.
echo "[health] DB 연결"
if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T pgbouncer \
    pg_isready -h 127.0.0.1 -p 5432 -U "${DB_USER:-campfire}" >/dev/null 2>&1; then
  echo "  ✓ DB ready (pgbouncer 경유)"
else
  echo "  ✗ DB pg_isready 실패"
  exit 1
fi

# 5. 분리 호스트 prometheus targets up 검사 — Sprint 1·2로 egress/livekit이 별 호스트로
#    분리됐는데 그 호스트가 다운되면 web-1 health는 통과하지만 운영 영향 큼.
#    prometheus targets API에서 role=egress/livekit role의 up 상태 확인.
echo "[health] 분리 호스트 (egress/livekit) prometheus targets"
prom_check=$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T prometheus \
    wget -qO- 'http://localhost:9090/prometheus/api/v1/targets' 2>/dev/null \
    | python3 -c "
import sys, json
try:
    d = json.load(sys.stdin)
    down = [(t['labels'].get('host','?'), t['labels'].get('role','?')) for t in d['data']['activeTargets']
            if t['labels'].get('role') in ('egress', 'livekit') and t['health'] != 'up']
    if down:
        for h, r in down: print(f'DOWN {r} {h}')
    else:
        print('OK')
except Exception as e:
    print(f'ERR {e}')
" 2>&1)
if echo "$prom_check" | grep -q "^OK$"; then
  echo "  ✓ 분리 호스트 모두 up"
elif echo "$prom_check" | grep -q "^DOWN"; then
  echo "  ⚠ 분리 호스트 다운 (deploy는 계속 — 별 호스트는 alert로 대응):"
  echo "$prom_check" | sed 's/^/    /'
else
  echo "  ⚠ prometheus targets 조회 실패 (skip)"
fi

# 6. Migration drift — 파일시스템 마이그레이션 수와 DB _prisma_migrations 적용 수 비교.
#    이전 사고(2026-05-07): step 5에서 cadvisor unpullable로 죽고 step 6 migration이 누락되어
#    schema-app drift가 30분간 방치됨. 이 가드는 배포 끝에 한 번 더 잡아주는 안전망.
#    SKIP_MIGRATION_DRIFT_CHECK=1: 외부 branch가 prod DB에 먼저 migration 적용한 상태에서 다른
#    branch의 무관한 UI/string 변경을 긴급 배포할 때만 일회용으로 사용. 평소엔 항상 검증.
echo "[health] migration drift 검사"
if [ "${SKIP_MIGRATION_DRIFT_CHECK:-0}" = "1" ]; then
  echo "  ⚠ SKIP_MIGRATION_DRIFT_CHECK=1 — drift 검사 건너뜀 (일회용)"
else
  LOCAL_COUNT="$(find /opt/campfire/prisma/migrations -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l | tr -d '[:space:]')"
  # DB 분리(2026-05-26 cutover) 이후 실제 운영 DB = managed PG. `docker compose exec postgres`로
  # 보면 옛 campfire-postgres orphan 컨테이너(롤백 윈도우용, cutover 시점에 동결)를 보게 되어
  # 항상 stale count → drift 오판 → 자동 롤백 트리거. 2026-05-27 STT 마이그레이션 deploy에서
  # 적발.
  # deploy.sh [6/9]와 동일 패턴으로 DIRECT_URL(managed PG 직결) + CA(TLS verify-full)
  # 마운트해서 진짜 운영 DB의 _prisma_migrations count 조회.
  # CA 파일은 DIRECT_URL의 sslrootcert가 가리키는 것과 일치해야 함: prod 기본 dbsystem.pub,
  # dev는 .env의 PG_CA_FILE=dbsystem_dev.pub. 과거 dbsystem.pub 하드코딩이라 dev에선 컨테이너에
  # 그 파일이 없어 psql 접속 실패→빈 count→거짓 drift→자동 롤백됐다(compose의 PG_CA_FILE 변수화와 동일 교정).
  # shellcheck disable=SC1090
  set -a; . "$ENV_FILE"; set +a
  PG_CA="/opt/campfire/infra/docker/pgbouncer/${PG_CA_FILE:-dbsystem.pub}"
  DB_COUNT="$(docker run --rm --network host \
      -v "${PG_CA}:${PG_CA}:ro" \
      postgres:16-alpine psql "$DIRECT_URL" -tAc \
      "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL" 2>/dev/null | tr -d '[:space:]')"
  if [ "$LOCAL_COUNT" = "$DB_COUNT" ] && [ -n "$DB_COUNT" ]; then
    echo "  ✓ migration drift 없음 (적용=$DB_COUNT)"
  else
    echo "  ✗ migration drift: 파일=$LOCAL_COUNT, DB=$DB_COUNT — prisma migrate deploy 누락 의심"
    exit 1
  fi
fi

echo "[health] 모든 검사 통과"
