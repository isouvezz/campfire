# Grafana 운영 가이드

## 데이터소스 + 대시보드 위치

| 파일 | 역할 |
|------|------|
| `provisioning/datasources/prometheus.yml` | Grafana 데이터소스 자동 등록 (Prometheus + Loki) |
| `provisioning/dashboards/default.yml` | 대시보드 provider (file-based) |
| `dashboards/campfire-overview.json` | 메인 운영 대시보드 |

운영 prometheus가 `--web.external-url=/prometheus/`로 떠 있어 Grafana datasource URL이 `http://prometheus:9090/prometheus`를 가리켜야 함. sub-path 누락 시 모든 query가 404 → 대시보드 전체 no-data.

## 임베딩 (admin /monitoring iframe)

`apps/admin/src/app/monitoring/page.tsx`가 `iframe src="/grafana/d/campfire-overview/campfire-overview?kiosk=tv&theme=dark"`로 임베딩.

조건:
- `GF_SECURITY_ALLOW_EMBEDDING=true` (docker-compose.prod.yml) — X-Frame-Options: deny 해제
- `GF_AUTH_ANONYMOUS_ENABLED=true` + `Viewer` role — iframe이 로그인 redirect 없이 dashboard 로드 가능
- admin CSP에 `frame-src 'self'` — same-origin iframe 허용
- nginx가 `/grafana/`를 sub-path proxy

## 보안 트레이드오프 (현재 — MVP)

### Anonymous Viewer 접근
**현재**: `GF_AUTH_ANONYMOUS_ENABLED=true`로 누구나 `https://<host>/grafana/`에 직접 접근 시 대시보드 viewing 가능. iframe이 로그인 없이 동작하기 위한 필수 조건.

**위험도**: 낮음.
- campfire-overview 대시보드 panel은 모두 numerical aggregate (socket connection 수, video participant 수, chat 메시지 rate, latency p95 등). PII 0건.
- 호스트 라벨이 `main` / `egress` / `livekit` 같은 역할 명만 노출 (실 IP는 메트릭 라벨에 없음 — `instance` 라벨에 docker network name만).
- 운영 정보 노출이지만 attack surface 확대는 아님.

**Phase 2 fix 옵션**:
1. **nginx auth_request + Grafana auth.proxy**: `/grafana/` 접근 시 nginx가 admin 세션 cookie 검증 → 통과 시 Grafana에 X-WEBAUTH-USER 헤더 주입. 가장 깔끔. 작업량 ~1일.
2. **nginx Referer 체크**: `/grafana/` 접근 시 Referer가 `/admin/monitoring`인 경우만 허용. 우회 쉬워 weak. 작업량 ~30분.
3. **IP allowlist**: 운영자 IP만 화이트리스트. 외부 사용 시나리오 차단. 작업량 ~10분.

Phase 2 진행 시 옵션 1 추천.

### Admin password
**현재**: `.env`의 `GRAFANA_PASSWORD`로 주입. `deploy.sh`가 신규 운영 시 32자 random 생성. 기존 .env에 누락된 경우 idempotent migration으로 append.

**docker-compose.prod.yml**에서 default 값 제거 (`${GRAFANA_PASSWORD:?...}`) — 누락 시 compose 시작 실패. 약한 default가 production에 흘러들어가는 사고 차단.

**현재 운영 password 회전**:
```bash
ssh ubuntu@<server-ip> "cd /opt/campfire/infra/docker && {
  NEW=\$(openssl rand -base64 24 | tr -d '/+=')
  sed -i 's/^GRAFANA_PASSWORD=.*/GRAFANA_PASSWORD='\$NEW'/' .env
  docker compose -f docker-compose.prod.yml up -d --no-deps grafana
}"
```

## 운영 절차

### Prometheus targets 추가 (egress / livekit 호스트)
`infra/prometheus/targets/*.json` 파일에 추가. file_sd로 30초마다 자동 reload. 자세한 절차는 `docs/RUNBOOK_EGRESS_SCALING.md` §2-7.

### 새 대시보드 추가
1. Grafana UI에서 dashboard 만든 후 JSON export
2. `infra/grafana/dashboards/<name>.json`으로 저장
3. 다음 deploy 시 provisioning이 자동 등록
4. dashboard UID를 명시적으로 박을 것 (admin embed URL이 UID 기반)

### Datasource URL 변경 (예: Prometheus가 sub-path 변경)
1. `provisioning/datasources/prometheus.yml`의 url 수정
2. `docker compose up -d --no-deps grafana` (provisioning 재로드)
