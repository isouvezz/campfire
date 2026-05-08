# Sprint 3 부하 테스트 시나리오

운영 인프라 capacity 검증 — spec `docs/superpowers/specs/2026-05-08-loadtest-sprint3.md`.

## 도구

```bash
brew install livekit-cli k6
```

- `lk` v2.16+ — `lk perf load-test`로 SFU 부하 (publisher + subscriber)
- `k6` — web/socket.io 부하

## 환경 변수

`.env.loadtest` (gitignore):
```
LIVEKIT_URL=wss://152.70.246.166/livekit/
LIVEKIT_API_KEY=campfire_d5171ce627014801
LIVEKIT_API_SECRET=xo5EJ3Qvq69d5TXSZmth2RQU917ykMsZFotAr3UwcI
WEB_URL=https://152.70.246.166
```

각 스크립트는 자동으로 `.env.loadtest`를 source하거나 환경변수 export 후 실행.

## 시나리오 실행 순서

순서대로 1개씩 — 결과 기록 후 다음.

```bash
cd infra/loadtest
source .env.loadtest

# A. baseline (50명 1강의, 5분)
./livekit-load-a-50p.sh

# B. 단일 강의 한도 (200명, 10분)
./livekit-load-b-200p.sh

# C. 멀티 강의 분산 (5강의 × 100명, 10분)
./livekit-load-c-5x100p.sh

# D. 8건 동시 녹화 (10분)
./livekit-load-d-8recording.sh

# F. 1000 동접 web (5분, 선택)
k6 run k6-web-1000ccu.js

# E. 24h soak (background)
nohup ./soak-24h.sh > soak.log 2>&1 &
```

## 모니터링

각 시나리오 동안:
- `https://152.70.246.166/admin/monitoring` — 호스트별 카드 (load/cpu/mem)
- `https://152.70.246.166/grafana/` — LiveKit metrics (필요 시 로컬 query)
- `https://152.70.246.166/prometheus/` — query UI (`livekit_room_total`, `livekit_egress_active`, `node_load1`)

## 비상 중단

- generator script Ctrl+C
- 운영 서버 LiveKit-1 / Egress-1 CPU > 95% 또는 packet loss > 5% 시 즉시 중단
- 자동 정리: LiveKit `room.empty_timeout: 30s` — generator 종료 후 30초 내 룸 정리

## 결과 보고서

각 시나리오 결과 → `docs/loadtest-results-2026-05-08.md`에 기록.
