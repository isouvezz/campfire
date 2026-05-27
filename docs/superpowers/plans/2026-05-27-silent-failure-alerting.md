# 조용한 실패 알림 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** health는 초록인데 기능이 죽는 "조용한 실패"(cron 작업 실패, 출석 webhook 파이프라인 사망)를 prometheus→alertmanager→Slack으로 자동 감지·발송한다.

**Architecture:** 전부 `apps/api` 안에서 완결. `cron-registry.executeCron`(모든 cron 단일 관문)에 status 카운터를 추가하고, 신규 5분 probe가 LiveKit 룸 참가자 vs open 출석 dwell을 룸 단위로 대조해 게이지를 세팅한다. prometheus 룰 2개가 이 메트릭을 평가한다. 앱 동작 로직 무변경(가산형).

**Tech Stack:** TypeScript, prom-client, node-cron(via cron-registry), livekit-server-sdk(RoomServiceClient), Prisma, prometheus/alertmanager, vitest.

**Spec:** `docs/superpowers/specs/2026-05-27-silent-failure-alerting-design.md`

---

### Task 1: cron 실행 status 카운터 (A)

**Files:**
- Modify: `apps/api/src/lib/metrics.ts` (Counter 추가)
- Modify: `apps/api/src/lib/cron-registry.ts` (3개 종료 분기에 inc)
- Test: `apps/api/src/lib/cron-registry.test.ts` (신규)

- [ ] **Step 1: metrics.ts에 카운터 추가**

`apps/api/src/lib/metrics.ts` 파일 끝에 추가 (기존 `Counter`가 이미 import되어 있음 — 1번째 줄 `import { Registry, Counter, Histogram, Gauge, collectDefaultMetrics } from 'prom-client';`):

```ts
// ──────────────────────────────────────────────
// 조용한 실패 알림 (silent-failure alerting)
// ──────────────────────────────────────────────

/** cron 작업 실행 종료 수 (status별). cron-registry.executeCron 단일 관문에서 inc. */
export const cronRunCounter = new Counter({
  name: 'campfire_cron_run_total',
  help: 'cron 작업 실행 종료 수 (job·status별)',
  labelNames: ['job', 'status'] as const,
  registers: [registry],
});
```

- [ ] **Step 2: cron-registry.ts에 inc 3곳 추가**

`apps/api/src/lib/cron-registry.ts` 상단 import에 추가:

```ts
import { cronRunCounter } from './metrics.js';
```

`executeCron` 안 3개 종료 지점에 inc 추가.

SKIPPED 분기 — `if (!job?.enabled) {` 블록 안, `cronJobRun.create({... SKIPPED ...})` 직후 `return;` 앞:

```ts
    cronRunCounter.inc({ job: name, status: 'SKIPPED' });
    return;
```

SUCCESS — `try {` 블록 안 `const result = await fn();` **바로 다음 줄**에 추가:

```ts
    const result = await fn();
    cronRunCounter.inc({ job: name, status: 'SUCCESS' });
```

FAILED — `catch (err) {` 블록 첫 줄(`const endedAt = new Date();` 위)에 추가:

```ts
  } catch (err) {
    cronRunCounter.inc({ job: name, status: 'FAILED' });
    const endedAt = new Date();
```

- [ ] **Step 3: 실패 테스트 작성**

`apps/api/src/lib/cron-registry.test.ts` 신규 생성:

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Prisma mock — dwell-session.test.ts와 동일한 hoisted 패턴.
const { prismaMock } = vi.hoisted(() => {
  const cronJob = { upsert: vi.fn(), findUnique: vi.fn() };
  const cronJobRun = { create: vi.fn(), update: vi.fn() };
  return { prismaMock: { cronJob, cronJobRun } };
});
vi.mock('./prisma.js', () => ({ prisma: prismaMock }));
// node-cron schedule은 테스트에서 실제 타이머 불필요 — no-op stub.
vi.mock('node-cron', () => ({ default: { schedule: vi.fn(() => ({ stop: vi.fn() })) } }));

import { registerCron, executeCron, _resetCronRegistry } from './cron-registry.js';
import { cronRunCounter } from './metrics.js';

async function counterValue(job: string, status: string): Promise<number> {
  const m = await cronRunCounter.get();
  const entry = m.values.find((v) => v.labels.job === job && v.labels.status === status);
  return entry?.value ?? 0;
}

describe('cron-registry status counter', () => {
  beforeEach(() => {
    _resetCronRegistry();
    cronRunCounter.reset();
    prismaMock.cronJob.upsert.mockResolvedValue({});
    prismaMock.cronJobRun.create.mockResolvedValue({ id: 'run-1' });
    prismaMock.cronJobRun.update.mockResolvedValue({});
  });

  it('성공 시 SUCCESS 카운터 증가', async () => {
    prismaMock.cronJob.findUnique.mockResolvedValue({ enabled: true });
    await registerCron({ name: 'job-ok', expression: '* * * * *', fn: () => 'done' });
    await executeCron('job-ok', 'CRON');
    expect(await counterValue('job-ok', 'SUCCESS')).toBe(1);
  });

  it('throw 시 FAILED 카운터 증가', async () => {
    prismaMock.cronJob.findUnique.mockResolvedValue({ enabled: true });
    await registerCron({ name: 'job-bad', expression: '* * * * *', fn: () => { throw new Error('boom'); } });
    await executeCron('job-bad', 'CRON');
    expect(await counterValue('job-bad', 'FAILED')).toBe(1);
  });

  it('비활성 시 SKIPPED 카운터 증가', async () => {
    prismaMock.cronJob.findUnique.mockResolvedValue({ enabled: false });
    await registerCron({ name: 'job-off', expression: '* * * * *', fn: () => 'x' });
    await executeCron('job-off', 'CRON');
    expect(await counterValue('job-off', 'SKIPPED')).toBe(1);
  });
});
```

- [ ] **Step 4: 테스트 실행**

Run: `pnpm --filter @campfire/api test cron-registry`
Expected: 3 passed.

- [ ] **Step 5: typecheck + 커밋**

```bash
pnpm --filter @campfire/api typecheck
git add apps/api/src/lib/metrics.ts apps/api/src/lib/cron-registry.ts apps/api/src/lib/cron-registry.test.ts
git commit -m "feat(api): cron 실행 status 카운터 (campfire_cron_run_total)"
```
(커밋 subject가 commitlint에 걸리면 한글로 시작: `feat(api): 크론 실행 status 카운터 추가`)

---

### Task 2: 출석 stalled 판정 순수 함수 (B-1)

**Files:**
- Create: `apps/api/src/scheduler/attendance-pipeline-probe.ts` (순수 함수 + 상수만, 스케줄러는 Task 3)
- Test: `apps/api/src/scheduler/attendance-pipeline-probe.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`apps/api/src/scheduler/attendance-pipeline-probe.test.ts` 신규 생성:

```ts
import { describe, it, expect } from 'vitest';
import { computeStalledRooms, type ProbeRoom } from './attendance-pipeline-probe.js';

const NOW = 1_000_000_000_000;
const GRACE = 3 * 60 * 1000;
const old = NOW - GRACE - 1000;      // grace 초과 (오래 접속)
const fresh = NOW - 60 * 1000;       // grace 미만 (방금 입장)

function room(name: string, parts: ProbeRoom['participants']): ProbeRoom {
  return { roomName: name, classId: name.slice('class-'.length), participants: parts };
}

describe('computeStalledRooms', () => {
  it('참가자 없으면 stalled 아님', () => {
    const rooms = [room('class-a', [])];
    expect(computeStalledRooms(rooms, new Set(), NOW, GRACE)).toEqual([]);
  });

  it('grace 넘긴 참가자 있고 open dwell 없으면 stalled', () => {
    const rooms = [room('class-a', [{ identity: 'u1', joinedAtMs: old }])];
    expect(computeStalledRooms(rooms, new Set(), NOW, GRACE)).toEqual([
      { roomName: 'class-a', classId: 'a' },
    ]);
  });

  it('open dwell 있으면 stalled 아님', () => {
    const rooms = [room('class-a', [{ identity: 'u1', joinedAtMs: old }])];
    expect(computeStalledRooms(rooms, new Set(['class-a']), NOW, GRACE)).toEqual([]);
  });

  it('grace 미만 참가자만 있으면 stalled 아님 (webhook 지연 유예)', () => {
    const rooms = [room('class-a', [{ identity: 'u1', joinedAtMs: fresh }])];
    expect(computeStalledRooms(rooms, new Set(), NOW, GRACE)).toEqual([]);
  });

  it('EG_ egress 레코더만 있는 룸은 stalled 아님', () => {
    const rooms = [room('class-a', [{ identity: 'EG_abc', joinedAtMs: old }])];
    expect(computeStalledRooms(rooms, new Set(), NOW, GRACE)).toEqual([]);
  });

  it('다중 룸 — open dwell 없는 룸만 stalled', () => {
    const rooms = [
      room('class-a', [{ identity: 'u1', joinedAtMs: old }]),
      room('class-b', [{ identity: 'u2', joinedAtMs: old }]),
    ];
    expect(computeStalledRooms(rooms, new Set(['class-b']), NOW, GRACE)).toEqual([
      { roomName: 'class-a', classId: 'a' },
    ]);
  });
});
```

- [ ] **Step 2: 테스트 실행 → 실패 확인**

Run: `pnpm --filter @campfire/api test attendance-pipeline-probe`
Expected: FAIL — `computeStalledRooms` is not exported / module not found.

- [ ] **Step 3: 순수 함수 구현**

`apps/api/src/scheduler/attendance-pipeline-probe.ts` 신규 생성 (순수 함수 + 상수만; 스케줄러 본체는 Task 3에서 추가):

```ts
/** grace 기본 3분 — webhook 지연·방금 입장 오탐 방지. */
export const GRACE_MS = 3 * 60 * 1000;

export interface ProbeRoom {
  roomName: string;          // 'class-{classId}'
  classId: string;
  participants: { identity: string; joinedAtMs: number }[];
}

/**
 * "룸에 grace 넘긴 비-egress 참가자가 있는데 그 룸 open VIDEO_LECTURE dwell이 0" = stalled.
 * webhook 내부 로직(parseUserId·viewer/publisher 등)을 복제하지 않는 거친 불변식 — 전면 사망 감지.
 */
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

- [ ] **Step 4: 테스트 실행 → 통과**

Run: `pnpm --filter @campfire/api test attendance-pipeline-probe`
Expected: 6 passed.

- [ ] **Step 5: 커밋**

```bash
git add apps/api/src/scheduler/attendance-pipeline-probe.ts apps/api/src/scheduler/attendance-pipeline-probe.test.ts
git commit -m "feat(api): 출석 stalled 판정 순수 함수 computeStalledRooms"
```

---

### Task 3: 출석 probe 스케줄러 배선 (B-2)

**Files:**
- Modify: `apps/api/src/lib/metrics.ts` (Gauge 추가)
- Modify: `apps/api/src/scheduler/attendance-pipeline-probe.ts` (스케줄러 본체 추가)
- Modify: `apps/api/src/server.ts` (init 등록)

- [ ] **Step 1: metrics.ts에 게이지 추가**

`apps/api/src/lib/metrics.ts`의 Task 1에서 추가한 블록 아래에:

```ts
/** 출석 파이프라인 사망 룸 (class_id별, 1=stalled). 매 probe 사이클 reset 후 stalled만 set. */
export const attendancePipelineStalledGauge = new Gauge({
  name: 'campfire_attendance_pipeline_stalled',
  help: 'LiveKit 강의 룸에 참가자가 있으나 출석(VIDEO_LECTURE) dwell이 0인 룸 (class_id별)',
  labelNames: ['class_id'] as const,
  registers: [registry],
});
```

- [ ] **Step 2: probe 스케줄러 본체 추가**

`apps/api/src/scheduler/attendance-pipeline-probe.ts` 상단에 import 추가:

```ts
import { RoomServiceClient } from 'livekit-server-sdk';
import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';
import { attendancePipelineStalledGauge } from '../lib/metrics.js';
```

파일 끝(순수 함수 아래)에 추가:

```ts
const ROOM_PREFIX = 'class-';

interface ProbeStats { skipped?: boolean; rooms: number; stalled: number; errors: number; }

/** voice-participant-sync와 동일하게 LIVEKIT env로 RoomServiceClient 구성. */
export async function runProbe(): Promise<ProbeStats> {
  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];
  const url = process.env['LIVEKIT_URL'] || process.env['LIVEKIT_HOST'];
  if (!apiKey || !apiSecret || !url) {
    // eslint-disable-next-line no-console
    console.warn('[attendance-probe] LIVEKIT env missing — skip');
    return { skipped: true, rooms: 0, stalled: 0, errors: 0 };
  }
  const svc = new RoomServiceClient(url.replace(/^ws/, 'http'), apiKey, apiSecret);

  let errors = 0;
  const allRooms = await svc.listRooms();
  const classRooms = allRooms.filter((r) => r.name.startsWith(ROOM_PREFIX));

  const rooms: ProbeRoom[] = [];
  for (const r of classRooms) {
    let participants: ProbeRoom['participants'] = [];
    try {
      const ps = await svc.listParticipants(r.name);
      participants = ps.map((p) => ({ identity: p.identity, joinedAtMs: Number(p.joinedAt) * 1000 }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('not found')) { errors++; /* eslint-disable-next-line no-console */ console.error(`[attendance-probe] listParticipants(${r.name}) failed:`, msg); }
      // room not found → 빈 룸 취급(participants=[])
    }
    rooms.push({ roomName: r.name, classId: r.name.slice(ROOM_PREFIX.length), participants });
  }

  const openDwell = await prisma.dwellSession.findMany({
    where: { type: 'VIDEO_LECTURE', endedAt: null },
    select: { targetId: true },
  });
  const openDwellRoomNames = new Set(
    openDwell.map((d) => d.targetId).filter((t): t is string => t !== null),
  );

  const stalled = computeStalledRooms(rooms, openDwellRoomNames, Date.now(), GRACE_MS);

  // 매 사이클 reset 후 stalled만 set — 옛 class_id 라벨 잔류 방지, 비stalled는 시계열 부재(알림 X).
  attendancePipelineStalledGauge.reset();
  for (const s of stalled) attendancePipelineStalledGauge.set({ class_id: s.classId }, 1);

  if (stalled.length > 0 || errors > 0) {
    // eslint-disable-next-line no-console
    console.log(`[attendance-probe] rooms=${rooms.length} stalled=${stalled.length} errors=${errors}`);
  }
  return { rooms: rooms.length, stalled: stalled.length, errors };
}

export async function initAttendancePipelineProbe(): Promise<void> {
  await registerCron({
    name: 'attendance-pipeline-probe',
    expression: '*/5 * * * *',
    description: '출석 파이프라인 사망 감지 — 참가자 있으나 출석 dwell 0인 강의 룸 (5분)',
    fn: runProbe,
  });
  // eslint-disable-next-line no-console
  console.log('[attendance-probe] registered every 5 min');
}
```

- [ ] **Step 3: server.ts에 init 등록**

`apps/api/src/server.ts` 상단 import 블록(다른 scheduler import 옆, 22번째 줄 근처)에 추가:

```ts
import { initAttendancePipelineProbe } from './scheduler/attendance-pipeline-probe.js';
```

스케줄러 init 블록(`await initCaptureCleanupScheduler();` 등이 있는 209번째 줄 근처)에 추가:

```ts
    await initAttendancePipelineProbe();
```

- [ ] **Step 4: typecheck + 기존 테스트 통과 확인**

Run: `pnpm --filter @campfire/api typecheck && pnpm --filter @campfire/api test`
Expected: typecheck 통과, 전체 테스트 통과 (Task 2 순수함수 테스트 포함).
주의: `p.joinedAt`이 bigint면 `Number(p.joinedAt)`이 처리. typecheck 에러 시 `Number(p.joinedAt ?? 0)`로 보정.

- [ ] **Step 5: lint + 커밋**

```bash
pnpm --filter @campfire/api lint
git add apps/api/src/lib/metrics.ts apps/api/src/scheduler/attendance-pipeline-probe.ts apps/api/src/server.ts
git commit -m "feat(api): 출석 파이프라인 사망 감지 probe (5분 주기, gauge)"
```

---

### Task 4: prometheus 알림 룰 (A + B)

**Files:**
- Modify: `infra/prometheus/rules/campfire.yml` (룰 2개 추가)

- [ ] **Step 1: 룰 추가**

`infra/prometheus/rules/campfire.yml`의 `campfire-platform` 그룹 `rules:` 리스트 끝(마지막 룰 다음, `campfire-host` 그룹 시작 전)에 추가:

```yaml
      # --- 조용한 실패: cron 작업 실패 ---
      - alert: CronJobFailed
        expr: increase(campfire_cron_run_total{status="FAILED"}[15m]) > 0
        for: 0m
        labels:
          severity: warning
          component: api
        annotations:
          summary: "cron 작업 실패: {{ $labels.job }}"
          description: "최근 15분 내 {{ $labels.job }} cron이 FAILED. api 로그 + cron_job_runs.error_message 확인."

      # --- 조용한 실패: 출석 파이프라인 사망 (webhook 전달 중단 등) ---
      - alert: AttendancePipelineStalled
        expr: campfire_attendance_pipeline_stalled > 0
        for: 5m
        labels:
          severity: critical
          component: attendance
        annotations:
          summary: "출석 파이프라인 사망 — class {{ $labels.class_id }}"
          description: "강의 룸 class-{{ $labels.class_id }}에 참가자가 있으나 출석(VIDEO_LECTURE) dwell이 0. LiveKit webhook 전달 점검(livekit.yaml webhook.urls → nginx 인그레스)."
```

- [ ] **Step 2: 룰 문법 검증 (promtool, 로컬 docker)**

Run:
```bash
docker run --rm --entrypoint promtool -v "$PWD/infra/prometheus/rules:/rules" prom/prometheus:latest check rules /rules/campfire.yml
```
Expected: `SUCCESS: N rules found` (N = 기존 + 2), 에러 없음.

- [ ] **Step 3: 커밋**

```bash
git add infra/prometheus/rules/campfire.yml
git commit -m "feat(infra): 조용한 실패 알림 룰 (CronJobFailed·AttendancePipelineStalled)"
```

---

### Task 5: prometheus 룰 핫리로드 활성화

**Files:**
- Modify: `infra/docker/docker-compose.prod.yml` (prometheus command에 lifecycle 플래그)

- [ ] **Step 1: lifecycle 플래그 추가**

`infra/docker/docker-compose.prod.yml`의 prometheus `command:` 리스트(`--config.file`, `--web.external-url`이 있는 ~210번째 줄)에 한 줄 추가:

```yaml
    command:
      - '--config.file=/etc/prometheus/prometheus.yml'
      - '--web.external-url=/prometheus/'
      - '--web.enable-lifecycle'
```

- [ ] **Step 2: compose 문법 검증**

Run:
```bash
DB_PASSWORD=x docker compose -f infra/docker/docker-compose.prod.yml --env-file /dev/null config --quiet 2>&1 | head
```
Expected: 출력 없음(문법 OK). env 미설정 경고는 무시.

- [ ] **Step 3: 커밋**

```bash
git add infra/docker/docker-compose.prod.yml
git commit -m "feat(infra): prometheus --web.enable-lifecycle (룰 핫리로드)"
```

---

### Task 6: 배포 + 런타임 검증

**Files:** 없음 (배포·검증만)

- [ ] **Step 1: 전체 검증**

Run: `pnpm --filter @campfire/api verify` (또는 `pnpm --filter @campfire/api lint && typecheck && test`)
Expected: 전부 통과.

- [ ] **Step 2: PR 생성 → 머지**

```bash
git push -u origin feat/silent-failure-alerting
gh pr create --base main --title "feat: 조용한 실패 알림 (cron FAILED + 출석 파이프라인 probe)" --body "spec/plan: docs/superpowers/{specs,plans}/2026-05-27-silent-failure-alerting*"
gh pr merge --squash --delete-branch   # 필요 시 --admin
```

- [ ] **Step 3: 배포** (prometheus가 lifecycle 플래그·신규 룰 로드하도록 recreate 포함)

Run: `cd infra && ./deploy.sh 152.70.246.166`  (sandbox 해제 필요)
Expected: `✅ 배포 완료`, health 전 항목 통과. deploy의 `docker compose up -d`가 api(신규 probe·카운터)와 prometheus(신규 룰·lifecycle) 재생성.

- [ ] **Step 4: 메트릭 노출 확인**

Run:
```bash
ssh ubuntu@152.70.246.166 "docker exec campfire-api sh -c 'wget -qO- http://localhost:3001/metrics' | grep -E 'campfire_cron_run_total|campfire_attendance_pipeline_stalled'"
```
Expected: `campfire_cron_run_total{...}` 라인 존재(probe 1회 이상 돈 뒤 cron 카운터 노출). attendance gauge는 stalled 없으면 시계열 부재일 수 있음(정상).

- [ ] **Step 5: prometheus가 신규 룰 로드했는지 확인**

Run:
```bash
ssh ubuntu@152.70.246.166 "docker exec campfire-prometheus sh -c 'wget -qO- http://localhost:9090/prometheus/api/v1/rules' | grep -oE 'CronJobFailed|AttendancePipelineStalled'"
```
Expected: 두 이름 모두 출력.

- [ ] **Step 6: WORKLOG 갱신 + 커밋**

`WORKLOG.md`에 작업 요약 1줄 추가 후:
```bash
git add WORKLOG.md && git commit -m "docs(worklog): 조용한 실패 알림 추가" && git push
```
(main 직접 push 금지 시 별도 PR 또는 다음 배포 묶음에 포함)

---

## 자체 검토 메모 (작성자)

- **Spec 커버리지**: A(카운터+룰)=Task1+4, B(순수함수)=Task2, B(배선)=Task3, B(룰)=Task4, prometheus reload=Task5, 검증=Task6. 누락 없음.
- **타입 일관성**: `ProbeRoom`/`computeStalledRooms` 시그니처가 Task2(정의)·Task3(사용)·테스트에서 동일. `campfire_cron_run_total{job,status}`·`campfire_attendance_pipeline_stalled{class_id}` 라벨명이 메트릭 정의·룰·검증에서 일치.
- **알려진 함정**: commitlint subject 대문자 라틴 거부 → 걸리면 한글 시작으로. deploy.sh는 sandbox 해제 필요. `p.joinedAt` bigint 가능 → `Number()` 처리.
