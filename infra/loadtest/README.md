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

# E. 라운지 100명 (lounge spatial, 5분)
./livekit-load-lounge-100p.sh

# F. 1000 동접 web (5분, 선택)
k6 run k6-web-1000ccu.js

# Soak. 24h soak (background)
nohup ./soak-24h.sh > soak.log 2>&1 &
```

### E. 라운지 100명 (lounge spatial)

`./livekit-load-lounge-100p.sh`

- 100 publishers + 100 subscribers
- 5분 지속, audio-only (video 없음, `--video-publish-fps 0`)
- 라운지는 모든 참여자가 양방향 audio publisher — 강의(1 publisher)와 다른 audio mesh 부담
- 합격 기준: SFU CPU < 70%, 평균 latency < 200ms, 패킷 손실 < 1%
- 시나리오 B(200p 강의) 대비 비교: 라운지는 DataChannel 위치 브로드캐스트 +α 부담
  - DataChannel load는 lk perf로 직접 측정 불가 — 실제 클라이언트 시나리오 후속 검토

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

---

## 음성채널 램프업 드라이버 (`ramp.mjs`)

5명짜리 비디오 음성방을 봇 agent에 점진 분배하며 서버 임계 동접 수를 찾는다.
서버 죽음 판정은 어드민 `/server-health`의 Grafana + LiveKit 노드 카드로 관찰한다.
설계: `docs/superpowers/specs/2026-06-02-loadtest-voice-ramp-driver-design.md`.

### 실행 위치 (중요)
봇 agent의 8080 포트는 **VCN 내부에서만** 열려 있다. 따라서 드라이버는 봇에 닿는 곳에서 실행해야 한다:
- **봇 VM에서 직접 실행 (권장, DB 불필요)** — 봇 VM엔 이미 node가 있고 VCN 내부망이라 다른 봇 private IP에 닿는다. `ramp.mjs` + `lib/ramp-plan.mjs` 두 파일만 scp 후 `--bots`로 봇 목록을 직접 지정하면 prisma·DB·node_modules 전부 불필요.
- web-1 등 VCN 내부 호스트에서 실행 (DB 모드 가능, `--use-private-ip`).
- 랩탑에서는 불가 (8080·DB 모두 VCN 전용).

### 사전 조건
- 각 봇 VM에 loadtest agent 가동 중일 것
- 환경변수: `LOADTEST_AGENT_SECRET`(필수)
- DB 모드(`--bots` 미사용) 시 추가로 `DATABASE_URL` + 봇이 DB에 seed돼 있을 것(`pnpm tsx prisma/seed-loadtest-bots.ts`)

> 음성 채널 자체는 seed 불필요 — 드라이버가 `ramp-voice-N` 룸을 LiveKit에 자동 생성한다.

### 봇 VM에서 DB 없이 실행 (실전 레시피)
```bash
# 1) 봇 VM(예: loadtest-1)에 파일 2개 복사 — lib/ 구조 유지 필수
#    (ramp.mjs가 ./lib/ramp-plan.mjs 를 import 하므로)
ssh ubuntu@<bot> 'mkdir -p /tmp/lt/lib'
scp infra/loadtest/ramp.mjs          ubuntu@<bot>:/tmp/lt/
scp infra/loadtest/lib/ramp-plan.mjs ubuntu@<bot>:/tmp/lt/lib/

# 2) 봇 VM에서 private IP 목록으로 실행 (스모크: 50명/10채널)
LOADTEST_AGENT_SECRET=<시크릿> node /tmp/lt/ramp.mjs \
  --bots "loadtest-1=10.0.1.171,loadtest-2=10.0.1.214,loadtest-3=10.0.1.212,loadtest-4=10.0.1.254" \
  --max-people 50 --step-interval 20
```
`--bots` 의 host는 실행 위치에서 닿는 IP를 그대로 적는다(여기선 private IP, `--use-private-ip` 불필요).

### 무부하 스케줄 미리보기
```bash
node infra/loadtest/ramp.mjs --dry-run --max-people 400
```

### 실제 램프업
```bash
LOADTEST_AGENT_SECRET=... node infra/loadtest/ramp.mjs --max-people 400 --step-interval 30
# 같은 VCN(web-1)에서 실행 시 private IP 경유:
LOADTEST_AGENT_SECRET=... node infra/loadtest/ramp.mjs --use-private-ip
```

### 주요 플래그
| 플래그 | 기본 | 의미 |
|---|---|---|
| `--people-per-channel` | 5 | 방당 인원(pub=N, sub=N-1) |
| `--no-video` | (video on) | 카메라 OFF |
| `--coarse-step` / `--fine-step` | 25 / 5 | 거친/정밀 스텝(명) |
| `--coarse-until` | 200 | 정밀 전환 경계(명) |
| `--max-people` | 400 | 안전 상한(명) |
| `--step-interval` | 30 | 스텝 간 대기(초) |
| `--duration-sec` | 2400 | 각 job 수명(초) |
| `--use-private-ip` | off | (DB 모드) bot.privateIp 경유 |
| `--bots` | (DB 사용) | DB 대신 봇 직접 지정: `id=host[:port],...` (prisma 불필요) |
| `--dry-run` | off | 호출 없이 스케줄만 출력 |

### 읽는 법
- 출력의 `⚠ N개 유실(봇 CPU 의심)` → **봇이 먼저 죽은 것**, 서버 한계 미측정
- 봇 다 ✓인데 그라파나에서 LiveKit이 꺾임 → **서버 임계점**
- 램프가 상한·봇포화에 도달하면 부하를 **유지한 채** 대기 — 그라파나 확인 후 Ctrl-C로 정리(미정리 시 `--duration-sec` 만료로 자동 종료)
