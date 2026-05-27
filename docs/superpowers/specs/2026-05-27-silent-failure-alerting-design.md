# 조용한 실패 알림 (Silent-Failure Alerting) 설계

> 작성: 2026-05-27 / 상태: 설계 확정(구현 대기)

## 배경 / 문제

2026-05-27 web×2 스케일업이 LiveKit webhook 전달 경로(web-1 호스트포트:3000 직결)를 끊어, **출입기록(VIDEO_LECTURE DwellSession)·녹화완료(EGRESS_ENDED) webhook이 몇 시간 동안 전면 중단**됐다. 그러나 배포 health 체크는 전부 통과(컨테이너 running·API 200·DB ready)했고, **사용자가 발견해 알릴 때까지 아무도 몰랐다**.

핵심 결함은 버그 자체가 아니라 **"조용한 실패"를 잡는 탐지 장치가 없다는 것**. health는 "프로세스 살아있음"만 보고, "기능이 실제로 일어나고 있는가"는 보지 않았다.

## 목표

운영 중 조용한 실패 2종을 **사람이 아니라 시스템이 먼저** Slack으로 알리게 한다:
- **A. 스케줄러(cron) 작업 실패** — 7종 cron 중 하나라도 FAILED
- **B. 출석 파이프라인 사망** — LiveKit 강의 룸에 참가자가 있는데 출석 기록(VIDEO_LECTURE dwell)이 전혀 안 생김 (= webhook 파이프라인 전면 중단)

## 비목표 (이번 범위 밖)

- web-side webhook 수신 카운터(web은 `/metrics` 미노출 — B가 증상으로 대체 감지하므로 불필요)
- 녹화/egress 전용 probe (같은 webhook 엔드포인트라 B가 신호 제공)
- 업무시간 윈도잉 (참가자 유무 가드가 조용한 시간 오탐을 자연히 제거)
- **참가자별 세밀 대조** (webhook 내부 로직 복제 필요 → 결합·오탐 위험. v1은 룸 단위 전면 사망만 감지. 부분 고장은 v2 후보)

## 기존 인프라 (재사용)

- `apps/api/src/lib/metrics.ts` — `prom-client` Registry + 기존 Counter/Gauge 다수
- `apps/api/src/server.ts:53` — `/metrics` 엔드포인트 노출
- `apps/api/src/lib/cron-registry.ts` — 모든 cron이 지나는 `executeCron` 단일 관문
- `RoomServiceClient` — `voice-participant-sync.ts`에서 이미 LiveKit 룸/참가자 조회에 사용
- alertmanager → Slack `#campfire-alerts` 연결됨(critical·warning 발송, info 미발송)
- `infra/prometheus/rules/campfire.yml` — 룰 파일(기존 `campfire-platform`, `campfire-host` 그룹)

## 설계

### A. cron 실패 알림 (severity=warning)

`executeCron`이 모든 cron의 종료 status(SUCCESS/FAILED/SKIPPED)를 기록하는 단일 관문이므로 여기에 카운터만 추가한다. 7종 기존 cron + 신규 probe까지 자동 커버.

- `metrics.ts`: `cronRunCounter = new Counter({ name: 'campfire_cron_run_total', help, labelNames: ['job','status'], registers: [registry] })`
- `cron-registry.ts`: 각 종료 분기(SUCCESS/FAILED/SKIPPED)에서 `cronRunCounter.inc({ job: name, status })`
- 룰 `CronJobFailed`: `increase(campfire_cron_run_total{status="FAILED"}[15m]) > 0`, `for: 0m`, severity=warning, component=api. description에 `{{ $labels.job }}` 포함.

### B. 출석 파이프라인 사망 알림 (severity=critical) — 룸 단위 거친 감지

webhook 내부 로직(parseUserId·viewer/publisher·exclusive close 등)을 복제하지 않고, **"룸에 사람이 있는데 그 룸 출석 dwell이 0"** 이라는 거친 불변식만 검사한다. 전면 사망(오늘 사고)을 오탐 거의 없이 포착하고, webhook 코드와 결합하지 않는다.

**신규 스케줄러** `apps/api/src/scheduler/attendance-pipeline-probe.ts`, `registerCron`으로 5분 주기 등록(`*/5 * * * *`).

매 실행:
1. `RoomServiceClient.listRooms()` → `class-`로 시작하는 룸만 필터, classId는 `class-` prefix 제거로 추출(인라인 — web의 `parseRoomName`에 의존하지 않음, 룸명 규칙 `class-{classId}` 고정)
2. 각 룸 `listParticipants()` → `{ identity, joinedAtMs }[]`
3. prisma: `dwellSession.groupBy` 또는 `findMany`로 **open VIDEO_LECTURE dwell**(`type=VIDEO_LECTURE, endedAt=null`)의 `targetId`(=roomName) 집합 구함
4. 순수 함수 `computeStalledRooms(rooms, openDwellRoomNames, nowMs, graceMs)` 호출
5. `attendancePipelineStalledGauge.reset()` 후, stalled 룸마다 `.set({ class_id }, 1)`

**순수 함수(테스트 대상, LiveKit/DB 비의존):**

```ts
export interface ProbeRoom {
  roomName: string;
  classId: string;
  participants: { identity: string; joinedAtMs: number }[];
}

/** 룸에 grace 넘긴 비-egress 참가자가 있는데 open dwell이 0인 룸 = stalled */
export function computeStalledRooms(
  rooms: ProbeRoom[],
  openDwellRoomNames: Set<string>,
  nowMs: number,
  graceMs: number,
): { roomName: string; classId: string }[] {
  const stalled: { roomName: string; classId: string }[] = [];
  for (const r of rooms) {
    const graceParticipants = r.participants.filter(
      (p) => !p.identity.startsWith('EG_') && nowMs - p.joinedAtMs > graceMs,
    );
    if (graceParticipants.length >= 1 && !openDwellRoomNames.has(r.roomName)) {
      stalled.push({ roomName: r.roomName, classId: r.classId });
    }
  }
  return stalled;
}
```

- `graceMs` 기본 3분 (webhook 지연·방금 입장 오탐 방지). 상수로 정의.
- `EG_` prefix = LiveKit egress 레코더(비유저) 제외. 안정적 관례.
- `metrics.ts`: `attendancePipelineStalledGauge = new Gauge({ name: 'campfire_attendance_pipeline_stalled', help, labelNames: ['class_id'], registers: [registry] })`
- 매 사이클 `reset()` 후 stalled만 `set(...,1)` → 비stalled 룸은 시계열 부재(=알림 안 함), 옛 라벨 잔류 방지.
- 룰 `AttendancePipelineStalled`: `campfire_attendance_pipeline_stalled > 0`, `for: 5m`(2 사이클 = 단발 blip 무시), severity=critical, component=attendance. description에 `{{ $labels.class_id }}` 포함.

### 에러 처리 / 자기 감시

- probe가 LiveKit 도달 실패: 로그 + early return(게이지 갱신 안 함 → 거짓 stalled 미생성). `listParticipants` room-not-found → 빈 배열 취급(voice-sync와 동일 패턴).
- probe 자체가 throw → `executeCron`이 잡아 cron status=FAILED → **A 알림이 probe 고장도 잡음**(자기 감시 루프).
- LIVEKIT env 누락 시 voice-sync처럼 경고 후 skip.

### prometheus 룰 reload

현재 compose의 prometheus에 `--web.enable-lifecycle`가 없어 룰은 startup에만 로드된다(핫리로드 불가). 본 작업에서:
- `infra/docker/docker-compose.prod.yml` prometheus command에 `--web.enable-lifecycle` 추가 → 컨테이너 recreate 시 신규 룰 로드 + 향후 `POST /-/reload` 가능.
- 배포 시 `docker compose up -d prometheus`로 recreate(또는 deploy가 전체 up -d). scrape 짧은 공백만 발생, 위험 낮음.

## 파일 구조

| 파일 | 변경 |
|---|---|
| `apps/api/src/lib/metrics.ts` | `cronRunCounter`, `attendancePipelineStalledGauge` 추가 |
| `apps/api/src/lib/cron-registry.ts` | 종료 분기 3곳에 `cronRunCounter.inc` |
| `apps/api/src/scheduler/attendance-pipeline-probe.ts` | 신규 — 스케줄러 + `computeStalledRooms` 순수 함수 |
| `apps/api/src/scheduler/attendance-pipeline-probe.test.ts` | 신규 — `computeStalledRooms` 단위 테스트 |
| `apps/api/src/lib/cron-registry.test.ts` | 신규 — 카운터 증가(SUCCESS/FAILED/SKIPPED) 검증 |
| `apps/api/src/server.ts` | probe `init...` 등록(기존 스케줄러 init 옆) |
| `infra/prometheus/rules/campfire.yml` | `CronJobFailed`, `AttendancePipelineStalled` 룰 +2 |
| `infra/docker/docker-compose.prod.yml` | prometheus `--web.enable-lifecycle` |

## 테스트 / 검증

- **단위**: `computeStalledRooms` — (1)참가자 없음→stalled 0, (2)전원 grace 미만→0, (3)grace 넘긴 참가자 있고 open dwell 있음→0, (4)grace 넘긴 참가자 있고 open dwell 0→stalled 1, (5)EG_ egress만 있는 룸→0, (6)다중 룸 일부만 stalled.
- **단위**: cron-registry — SUCCESS/FAILED/SKIPPED 각각 카운터 inc 확인.
- **정적**: `promtool check rules infra/prometheus/rules/campfire.yml`, `pnpm --filter @campfire/api typecheck/lint/test`.
- **배포 후 런타임**: `/metrics`에 `campfire_cron_run_total`·`campfire_attendance_pipeline_stalled` 노출 확인. prometheus가 신규 룰 로드(`/prometheus` rules 페이지 또는 `promtool`)·알림 평가 확인.

## 성공 기준

- 7종 cron 중 하나가 FAILED 시 15분 내 Slack(warning) 발송.
- LiveKit 강의 룸에 참가자가 있는데 출석 dwell이 0인 상태가 ~8분 지속 시 Slack(critical, class_id 포함) 발송.
- 정상 운영(조용한 시간·정상 출석)에서는 오탐 없음.
- 앱 기능 동작 로직 무변경(가산형). 데이터/금지영역 미수정.
