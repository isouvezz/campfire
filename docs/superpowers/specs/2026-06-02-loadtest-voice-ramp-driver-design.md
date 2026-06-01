# 음성채널 램프업 부하 드라이버 설계

- **작성일**: 2026-06-02
- **작성자**: AXP (재헌 위임) + Claude
- **상태**: 설계 확정 (구현 대기)
- **관련 코드**: `infra/loadtest/agent/`, `apps/admin/src/app/load-test/`, `apps/admin/src/app/server-health/`

## 1. 배경 & 목표

### 풀려는 문제
"서버 스펙에서 5명짜리 음성 채널(카메라 ON)을 동시에 몇 개까지 띄울 수 있는가 — 어느 동접 수에서 서버가 다운되는가"를 측정한다.

### 알려진 사실 (이전 실측)
- 50명 × 8방 = **400명 동접에서 죽음**
- 소규모 다수 방일 때는 **300명도 버거움** ← 이번 테스트 패턴(5명 × 다수 채널)이 바로 이 "더 힘든" 케이스
- 따라서 죽는 지점은 **대략 300명 부근**으로 예상

### 기존 패널의 한계
현 어드민 부하테스트 패널(`apps/admin/src/app/load-test/`)은 **1 job = 1 room = 1 bot** 구조라, 폼에서 타겟·봇·인원수를 하나씩 골라 제출한다. 5명짜리 방 K개를 띄우려면 **K번 폼 제출**이 필요해 "죽을 때까지 점진적으로 램프업"하는 시나리오에 부적합하다.

### 목표
봇 4대(`loadtest-1~4`) agent에 직접 부하 job을 분배하여, 5명 비디오 음성방을 **점진적으로(적응형 스텝)** 추가하면서 서버가 꺾이는 동접 수를 찾는 독립 드라이버 스크립트를 만든다.

## 2. 범위 & 역할 경계

### 드라이버가 하는 것
- 5명짜리 비디오 음성방을 점진적으로 LiveKit에 추가
- 봇 4대에 부하 분배(잔여 capacity 기반)
- 봇별 부하/실패를 실시간 출력 → **봇 한계 vs 서버 한계 구분**
- 종료(Ctrl-C/상한 도달) 시 전 봇 job 정리

### 드라이버가 안 하는 것 (의도적 제외 — YAGNI)
- **서버 죽음 판정**: 사용자가 어드민 `/server-health`의 Grafana 임베드(`/grafana/d/campfire-overview`) + LiveKit 클러스터/노드 헬스 카드로 직접 관찰한다. 드라이버는 부하 주입과 봇 측 상태 보고만 담당한다.
- **어드민 DB(`LoadtestJob`) 추적**: 이 테스트는 그라파나로 관찰하므로 DB job 테이블 표시 가치가 낮다. agent를 직접 호출하므로 어드민 `RunningJobsTable`엔 안 뜨지만, 봇 `/status`에는 잡히므로 `BotFleetCard`에는 반영된다.
- **실제 캠프파이어 채널 seed**: raw LiveKit 방을 쓰므로 불필요(아래 3.2).

## 3. 핵심 설계 결정

### 3.1 접근 방식: 독립 드라이버 + agent 직접 호출
- 검토한 대안: (A) 어드민 패널 배치 UI 모드, (B) 독립 드라이버 직접 호출 ⭐, (C) 배치 API + CLI 하이브리드
- **B 채택 이유**: "죽을 때까지 램프업 + 그라파나 관찰" 목표에 가장 정확히 맞고, 시스템이 이미 노출한 agent HTTP API(`POST /jobs`, Bearer 인증)를 그대로 사용해 빌드량이 최소다. A는 점진 램프에 부적합·빌드량 큼, C는 NextAuth 세션 쿠키 마찰.

### 3.2 방 종류: raw LiveKit 방 (seed 불필요)
- `lk perf load-test --room ramp-voice-N`을 호출하면 **LiveKit이 해당 방을 자동 생성**한다. 캠프파이어 DB의 `Channel` 레코드는 실제 유저가 앱으로 입장할 때만 필요하며 **미디어 서버(SFU) 부하 자체와는 무관**하다.
- 측정 대상 = **LiveKit 시그널링 + 미디어 서버 용량**. 이전에 죽은 원인이 미디어 서버라면 이 모델로 충분하다.
- 방 이름 규칙: `ramp-voice-1` … `ramp-voice-N` (드라이버가 인덱스 증가로 자동 부여)

### 3.3 부하 모델 (5명 mesh)
방당:
- `publisherCount = 5` → `--audio-publishers 5`, `--video-publishers 5`(video ON 시)
- `subscriberCount = 4` (= N-1) → `--subscribers 4`, 강의실 mesh 부하 시뮬레이션 (기존 `jobs/route.ts:72` 로직과 동일)
- **봇 capacity 사용량 = pub + sub = 9/방**

### 3.4 적응형 램프 (죽는 지점 정밀 측정)
- `totalPeople < coarseUntil`(기본 200명): **거친 스텝 +25명(5방)** — 빠르게 접근
- 그 이후: **정밀 스텝 +5명(1방)** — 명 단위 임계점 포착
- 스텝 간 `step-interval`(기본 30초) 대기 — 메트릭 안정화 & 사용자 관찰 시간

## 4. 파라미터 (CLI 플래그 + 기본값)

| 플래그 | 기본 | 의미 |
|---|---|---|
| `--people-per-channel` | 5 | 방당 인원 (pub=5, sub=4 자동 도출) |
| `--video` | true | 카메라 ON (audio+video publish) |
| `--coarse-step` | 25 (명) | 거친 구간 스텝 (5방) |
| `--fine-step` | 5 (명) | 정밀 구간 스텝 (1방) |
| `--coarse-until` | 200 (명) | 이 지점까지 거친 스텝, 이후 정밀 |
| `--max-people` | 400 (명, 80방) | 안전 상한 (보통 그 전에 죽음/봇포화) |
| `--step-interval` | 30 (초) | 스텝 간 대기 (메트릭 관찰) |
| `--duration-sec` | 2400 | 각 job 수명 (전체 램프보다 길게) |
| `--use-private-ip` | false | 봇 private IP 사용 (VCN 내부 실행 시) |
| `--dry-run` | false | 실제 호출 없이 램프 계획만 출력 |

- 환경변수: `LOADTEST_AGENT_SECRET`(필수, Bearer), `DATABASE_URL`(봇 목록 조회)

## 5. 봇 목록 소스

- **DB `LoadtestBot`(enabled=true)에서 읽음** — `seed-loadtest-bots.ts`가 채우는 단일 진실 소스. IP 하드코딩 회피.
- 사용 필드: `id, publicIp, privateIp, agentPort, enabled`
- 호스트 결정: 기본 `publicIp`, `--use-private-ip` 시 `privateIp`(있으면). 기존 `loadtest-agent-client.ts`의 `LOADTEST_AGENT_USE_PRIVATE_IP` 로직과 동일 철학.
- 잔여 capacity는 **봇 `/status`의 live `remainingCapacity`**를 신뢰 (DB `capacityMax` 표시값 아님 — agent 내부 `CAPACITY_MAX`=700 기준).

## 6. 핵심 루프 (의사코드)

```
bots = DB에서 enabled LoadtestBot 로드
totalPeople = 0
channelIdx = 0
expectedJobsPerBot = {}   // 봇별 기대 job 수 추적

while totalPeople < maxPeople:
    step = (totalPeople < coarseUntil) ? coarseStep : fineStep
    channelsToAdd = step / peoplePerChannel        // 25/5=5 또는 5/5=1

    for k in 1..channelsToAdd:
        status = 전 봇 /status 폴링
        bot = remainingCapacity ≥ 9 인 online 봇 중 잔여 최대
        if bot 없음:
            log "전 봇 포화 — {totalPeople}명에서 봇 한계 (서버 아님)"
            break out
        channelIdx++
        roomName = `ramp-voice-${channelIdx}`
        POST bot/jobs { id: roomName, roomName, publisherCount:5,
                        subscriberCount:4, videoEnabled, durationSec }
            on 409 capacity_exceeded: 봇 full 표시, 다른 봇 재시도
            on error: 봇 실패 로그, 다른 봇 재시도
        expectedJobsPerBot[bot.id]++

    totalPeople += (실제 추가된 방 수 * peoplePerChannel)
    printAggregateTable(전 봇 /status, expectedJobsPerBot)
    sleep(stepInterval)        // 사용자가 그라파나 관찰
```

## 7. 봇 죽음 vs 서버 죽음 구분 (핵심 가치)

- 드라이버가 봇별 **기대 job 수**(`expectedJobsPerBot`)를 추적
- 매 `/status` 폴링마다 실제 `runningJobs.length`와 비교:
  - 실제 < 기대 → lk perf 프로세스가 죽음 → **`⚠ loadtest-2 봇 job 3개 유실 — 봇 CPU 한계, 서버 아님`** 출력
  - `/status` 타임아웃 → 봇 VM 자체 과부하 경고
- **서버 죽음**은 드라이버가 직접 판정하지 않음 — 사용자가 그라파나에서 (LiveKit 노드 빨강 / CPU 포화 / 참가자 plateau)로 확인. 드라이버 출력(봇 정상인데 부하가 안 늘어남)과 그라파나(서버 포화)를 교차 대조해 "서버가 먼저 죽었음"을 판정.

## 8. 출력 형식 (예시)

```
[step 9] +5 → 목표 205명 (41방)  경과 5m00s
  loadtest-1  11방  99/700  ✓
  loadtest-2  10방  90/700  ✓
  loadtest-3  10방  90/700  ✓
  loadtest-4  10방  90/700  ✓
  합계: 41방 / 205 pub / 164 sub (369 시뮬 클라이언트)
```

봇 유실 감지 시:
```
  loadtest-2   7방  63/700  ⚠ 기대 10방 / 실제 7방 — 3개 유실(봇 CPU 의심)
```

## 9. 정리 (cleanup)

- `SIGINT`(Ctrl-C) 핸들러 → 띄운 모든 job에 대해 해당 봇으로 `DELETE /jobs/{id}` 호출
- 백스톱: 각 job의 `durationSec` 만료로도 자동 종료 (드라이버가 비정상 종료해도 방이 영원히 안 남도록)

## 10. 파일 구조 & 테스트

| 파일 | 역할 |
|---|---|
| `infra/loadtest/ramp.mjs` | 메인 드라이버 (CLI 파싱, 루프, HTTP/DB I/O, 출력, cleanup) |
| `infra/loadtest/lib/ramp-plan.mjs` | **순수 함수** — `planStep(totalPeople, config)`, `pickBot(botsWithStatus, loadPerChannel)`, `formatAggregate(...)` |
| `infra/loadtest/agent/test/ramp-plan.test.mjs` | 순수 함수 단위 테스트 (기존 `node --test` 컨벤션) |
| `infra/loadtest/README.md` | 사용법 섹션 추가 |

### 테스트 전략
- **순수 로직 분리·단위 테스트**: 스텝 계획(거친/정밀 전환 경계), 봇 선택(잔여 최대·포화 시 null), 집계 포맷팅을 `ramp-plan.mjs`로 분리해 `node --test`로 검증
- **`--dry-run`**: agent/DB 호출 없이 전체 램프 계획(스텝별 목표 인원·방 수·예상 봇 분배)을 출력 — 수동 검증
- HTTP/DB 사이드이펙트는 단위 테스트 제외(드라이버 통합부)

### CONSTITUTION 준수
- 금지 영역(Prisma migrations, NextAuth core, Socket.io room/event, LiveKit token/webhook, .env, deploy.sh) 미접촉 — 순수 신규 인프라 스크립트
- 신규 코드에 단위 테스트 동행
- `pnpm verify` 영향 없음(인프라 .mjs는 별도 node --test)

## 11. 리스크 & 주의

- **봇 CPU가 서버보다 먼저 죽을 수 있음**: 5명×video → 80방 시 video publisher 400개 = 봇당 ~100 인코더. 드라이버의 봇 유실 감지(7절)가 이 경우를 식별. 봇이 먼저 포화되면 "서버 한계 미측정"으로 명시.
- **동시 접속 버스트**: 거친 스텝(+5방 동시 발사) = 25명 동시 입장으로 어느 정도 버스트 재현. lk perf 기본 `--num-per-second 10`은 방 내부 입장률. 필요 시 후속으로 join-rate 플래그 추가 고려(현재 범위 외).
- **raw 방은 앱 토큰/소켓 경로 미포함**: 이전 죽음이 앱 입장 경로였다면 이 테스트로는 못 잡음. 그 경우 별도 테스트(실제 채널 seed)로 후속.
