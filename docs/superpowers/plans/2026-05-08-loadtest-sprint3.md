# Sprint 3 부하 테스트 — Implementation Plan

- **Spec**: `docs/superpowers/specs/2026-05-08-loadtest-sprint3.md`
- **Tier**: 2

## PR 분할

### PR-1 — 부하 generator 스크립트 (1.5시간)
**파일**:
- `infra/loadtest/README.md`
- `infra/loadtest/livekit-load-a-50p.sh` (시나리오 A)
- `infra/loadtest/livekit-load-b-200p.sh` (시나리오 B)
- `infra/loadtest/livekit-load-c-5x100p.sh` (시나리오 C)
- `infra/loadtest/livekit-load-d-8recording.sh` (시나리오 D)
- `infra/loadtest/k6-web-1000ccu.js` (시나리오 F)
- `infra/loadtest/soak-24h.sh` (시나리오 E)

각 스크립트:
- livekit-cli 또는 k6 wrapper
- token 자동 생성 (LIVEKIT_API_KEY/SECRET을 .env에서)
- WS URL = `wss://152.70.246.166/livekit/`

**검증**: dry-run (1명 publisher만)

### Manual — 시나리오 A 실행 (5분 + 5분 분석)
- 부하 generator 시작
- prometheus + admin /monitoring 모니터링
- 결과 baseline 기록

### Manual — 시나리오 B (10분 + 분석)
- 200명 강의 한계 검증
- packet loss / CPU 결과 기록

### Manual — 시나리오 C (10분 + 분석)
- 5강의 × 100명 분산 검증
- LiveKit room별 분산 확인

### Manual — 시나리오 D (10분 + 분석)
- 8건 동시 녹화
- egress admission 검증

### Manual (선택) — 시나리오 F (5분)
- 1000 동접 web 부하

### Manual — 시나리오 E (24h, 별도)
- soak — background로 시작 후 다음 날 결과 확인

### PR-2 — 결과 보고서 + 튜닝 (1시간)
**파일**:
- `docs/loadtest-results-2026-05-08.md` (신규)
- 발견에 따라 `livekit.yml`, `egress-config.yaml`, `prometheus/rules/campfire.yml` 튜닝
- `docs/RUNBOOK_LOAD_LIMITS.md` (신규)

### PR-3 — WORKLOG + ADR status (30분)
- `WORKLOG.md` session 16-34 entry
- `docs/adr/005-livekit-multinode-scaling.md` Phase 2.0 Capacity 검증 완료 추가
- `docs/adr/007-egress-scaling.md` Phase 1 Capacity 검증 완료 추가

## 일정

- PR-1: 1.5h
- 시나리오 A~D 실행 + 분석: 1.5h (각 ~20분)
- 시나리오 F (선택): 0.5h
- 시나리오 E: background 24h (다음 세션에서 결과 확인)
- PR-2/3: 1.5h

**합계 약 5h** (E 제외, E는 다음 세션 결과만)
