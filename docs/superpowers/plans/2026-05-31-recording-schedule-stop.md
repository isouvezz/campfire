# 강의 녹화 시간 스케줄(자동 종료) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 클래스별 녹화 시간창(`recordingSchedule`)을 두어, 창 안에서만 egress 녹화를 시작하고 창이 끝나면 자동 종료(stopEgress)해 runaway 녹화·STT 오염을 차단한다.

**Architecture:** 공용 순수 함수 `isOutsideRecordingWindow(schedule, now)`(packages/shared)를 ① apps/web webhook 시작 게이팅과 ② apps/api 1분 크론 자동 종료가 공유. 종료는 apps/api가 `EgressClient.stopEgress` 직접 호출(기존 스케줄러 패턴), DB 최종화는 기존 `egress_ended` webhook이 처리. 빈/깨진 스케줄은 보수적으로 차단·종료 안 함.

**Tech Stack:** Next.js API Routes(web), node-cron 스케줄러(api), Prisma/PostgreSQL(jsonb), livekit-server-sdk EgressClient, Zod, Vitest. 설계: `docs/superpowers/specs/2026-05-31-recording-schedule-stop-design.md`.

**워크트리 셋업(구현 시작 전 1회):** 루트에서 `pnpm install`, 이후 `./node_modules/.bin/prisma generate --schema prisma/schema.prisma`(Task 2 후 재실행). 커밋 subject는 한글로 시작(commitlint). `npx`는 rtk 훅에 막히니 `./node_modules/.bin/<tool>` 사용.

---

## File Structure

| 파일 | 책임 |
|---|---|
| `packages/shared/src/recording-schedule.ts` (신규) | `isOutsideRecordingWindow(schedule, now)` 순수 함수 |
| `packages/shared/src/index.ts` | 위 re-export |
| `packages/shared/src/contracts/index.ts` | ClassDto `recordingSchedule` |
| `prisma/schema.prisma` | Class `recordingSchedule`, Recording `endReason` |
| `prisma/migrations/<ts>_recording_schedule/migration.sql` (신규) | 컬럼 2개 추가 |
| `apps/web/src/app/api/v1/classes/[classId]/route.ts` | GET 응답 필드 |
| `apps/web/src/app/api/v1/classes/[classId]/settings/route.ts` | PATCH 검증·저장·응답 |
| `apps/web/src/app/api/v1/livekit/webhook/route.ts` | maybeStartRecording 시작 게이팅 |
| `apps/api/src/scheduler/recording-schedule-stop.ts` (신규) | selectRecordingsToStop + 1분 크론 + stopEgress |
| `apps/api/src/server.ts` | 크론 init 등록 |
| `apps/web/.../tabs/ScheduleRulesEditor.tsx` (신규) | 공용 규칙 편집 컴포넌트 |
| `apps/web/.../tabs/CameraCaptureScheduleSection.tsx` | 규칙부를 공용 컴포넌트로 교체 |
| `apps/web/.../tabs/RecordingScheduleSection.tsx` (신규) | 녹화 스케줄 UI |
| `apps/web/.../tabs/GeneralTab.tsx` | 녹화 섹션 연결 |

---

## Task 1: 공용 `isOutsideRecordingWindow` (shared)

**Files:**
- Create: `packages/shared/src/recording-schedule.ts`
- Create: `packages/shared/src/recording-schedule.test.ts`
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: 실패 테스트 작성**

`packages/shared/src/recording-schedule.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { isOutsideRecordingWindow } from './recording-schedule';

// KST 시각 → UTC Date. 2026-05-28(목) 14:00 KST = 2026-05-28T05:00:00Z
const kst = (iso: string) => new Date(new Date(`${iso}+09:00`).toISOString());
const thuRule = [{ days: [4], start: '10:00', end: '13:00' }];

describe('isOutsideRecordingWindow', () => {
  it('창 안(목 12:00)이면 false', () => {
    expect(isOutsideRecordingWindow(thuRule, kst('2026-05-28T12:00:00'))).toBe(false);
  });
  it('창 밖(목 14:00)이면 true', () => {
    expect(isOutsideRecordingWindow(thuRule, kst('2026-05-28T14:00:00'))).toBe(true);
  });
  it('빈 스케줄이면 false(차단·종료 안 함)', () => {
    expect(isOutsideRecordingWindow([], kst('2026-05-28T14:00:00'))).toBe(false);
    expect(isOutsideRecordingWindow(null, kst('2026-05-28T14:00:00'))).toBe(false);
  });
  it('깨진 스케줄이면 false(보수적)', () => {
    expect(isOutsideRecordingWindow('nope', kst('2026-05-28T14:00:00'))).toBe(false);
    expect(isOutsideRecordingWindow([{ days: [9], start: 'x', end: 'y' }], kst('2026-05-28T14:00:00'))).toBe(false);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/shared test recording-schedule`
Expected: FAIL — module not found.

- [ ] **Step 3: 구현 작성**

`packages/shared/src/recording-schedule.ts`:
```ts
import { CaptureScheduleSchema, isCaptureActiveNow } from './camera-capture-schedule';

/**
 * 클래스가 녹화 시간창을 설정했고 지금이 그 창 "밖"인지.
 * - 스케줄이 유효한 비어있지 않은 규칙 배열일 때만 판정. 그 외(빈 배열/깨진 데이터)는 false.
 * - true면: 시작 게이팅에서 녹화 시작 생략, 자동 종료 크론에서 stopEgress 대상.
 * 공휴일은 미적용(녹화는 공휴일에도 함) → excludeHolidays=false.
 */
export function isOutsideRecordingWindow(schedule: unknown, nowUtc: Date): boolean {
  const parsed = CaptureScheduleSchema.safeParse(schedule);
  if (!parsed.success || parsed.data.length === 0) return false;
  return !isCaptureActiveNow(parsed.data, false, [], nowUtc);
}
```

`packages/shared/src/index.ts` 끝에 추가:
```ts
export { isOutsideRecordingWindow } from './recording-schedule';
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/shared test recording-schedule`
Expected: PASS (4 tests). 그리고 `pnpm --filter @campfire/shared typecheck`(Prisma generate 후) 통과.

- [ ] **Step 5: 커밋**

```bash
git add packages/shared/src/recording-schedule.ts packages/shared/src/recording-schedule.test.ts packages/shared/src/index.ts
git commit -m "feat(shared): 녹화 시간창 판정 isOutsideRecordingWindow 추가"
```

---

## Task 2: Prisma 스키마 + 마이그레이션 (Review Gate)

**Files:**
- Modify: `prisma/schema.prisma` (Class model ~line 162 영역, Recording model ~line 294)
- Create: `prisma/migrations/20260531130000_recording_schedule/migration.sql`

> **Review Gate:** DB 미연결. `migrate diff`는 shadow DB가 필요해 오프라인 실패 → 아래 SQL을 직접 작성. `prisma migrate dev/deploy/db push` 금지.

- [ ] **Step 1: 스키마 수정**

`prisma/schema.prisma` `Class` 모델에서 `cameraCaptureManualHolidays` 줄 아래에 추가:
```prisma
  recordingSchedule            Json     @default("[]") @map("recording_schedule")
```
`Recording` 모델에서 `triggeredBy` 줄 아래에 추가:
```prisma
  endReason         String?          @map("end_reason")
```

- [ ] **Step 2: 스키마 유효성 확인**

Run: `./node_modules/.bin/prisma validate --schema prisma/schema.prisma` (필요 시 더미 `DATABASE_URL`/`DIRECT_URL` env)
Expected: "is valid".

- [ ] **Step 3: 마이그레이션 SQL 직접 작성**

`prisma/migrations/20260531130000_recording_schedule/migration.sql`:
```sql
ALTER TABLE "classes" ADD COLUMN "recording_schedule" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "recordings" ADD COLUMN "end_reason" TEXT;
```
(테이블명 확인됨: Class→`classes`, Recording→`recordings`. 데이터 플립 없음 — 기존 녹화 동작 불변.)

- [ ] **Step 4: Prisma Client 재생성**

Run: `./node_modules/.bin/prisma generate --schema prisma/schema.prisma`
Expected: 성공. `Class.recordingSchedule`, `Recording.endReason` 타입 생성.

- [ ] **Step 5: 커밋**

```bash
git add prisma/schema.prisma prisma/migrations/20260531130000_recording_schedule/migration.sql
git commit -m "feat(db): 녹화 시간창·종료사유 컬럼 추가"
```

---

## Task 3: ClassDto 확장 (contracts + GET 라우트)

**Files:**
- Modify: `packages/shared/src/contracts/index.ts` (ClassDto)
- Modify: `apps/web/src/app/api/v1/classes/[classId]/route.ts` (GET data)

- [ ] **Step 1: ClassDto에 필드 추가**

`packages/shared/src/contracts/index.ts`의 `ClassDto`에서 `cameraCaptureManualHolidays: string[];` 아래에 추가:
```ts
  recordingSchedule: CaptureScheduleRule[];
```
(`CaptureScheduleRule`는 이미 이 파일 상단에서 import됨.)

- [ ] **Step 2: GET 라우트 응답 확장**

`apps/web/src/app/api/v1/classes/[classId]/route.ts`의 `data`에서 `cameraCaptureManualHolidays: ...,` 아래에 추가:
```ts
      recordingSchedule: (cls.recordingSchedule ?? []) as unknown as CaptureScheduleRule[],
```
(파일 상단에 `import type { CaptureScheduleRule } from '@campfire/shared';`가 없으면 추가 — Task 4(설정 라우트)와 달리 이 파일엔 기존 import 확인 후 없으면 추가.)

- [ ] **Step 3: 타입체크 확인**

Run: `pnpm --filter @campfire/shared typecheck && pnpm --filter @campfire/web typecheck`
Expected: 에러 없음.

- [ ] **Step 4: 커밋**

```bash
git add packages/shared/src/contracts/index.ts "apps/web/src/app/api/v1/classes/[classId]/route.ts"
git commit -m "feat: ClassDto·클래스 GET에 recordingSchedule 노출"
```

---

## Task 4: 설정 PATCH 검증·저장·응답

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/settings/route.ts`
- Modify: `apps/web/src/app/api/v1/classes/[classId]/settings/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트 추가**

기존 `__tests__/route.test.ts`의 `describe` 안에 테스트 추가(기존 `mockPrisma.class.update.mockResolvedValue`에 `recordingSchedule` 필드 포함하도록 갱신; 없으면 새 describe). 핵심 추가:
```ts
  it('recordingSchedule 정상 저장 + 응답 포함', async () => {
    mockPrisma.class.update.mockResolvedValue({
      id: 'c1', name: 'n', description: null, isArchived: false,
      brandingMode: 'inherit', brandingText: null, brandingImage: null, homepageUrl: null,
      cameraCaptureEnabled: false, cameraCaptureSchedule: [], cameraCaptureExcludeHolidays: false, cameraCaptureManualHolidays: [],
      recordingSchedule: [{ days: [4], start: '10:00', end: '13:00' }],
      createdAt: new Date(), updatedAt: new Date(),
    });
    const res = await PATCH(req({ recordingSchedule: [{ days: [4], start: '10:00', end: '13:00' }] }), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data.class.recordingSchedule).toEqual([{ days: [4], start: '10:00', end: '13:00' }]);
    expect(mockPrisma.class.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ recordingSchedule: [{ days: [4], start: '10:00', end: '13:00' }] }) }),
    );
  });
  it('잘못된 recordingSchedule은 400', async () => {
    const res = await PATCH(req({ recordingSchedule: [{ days: [9], start: '99:99', end: '00:00' }] }), { params });
    expect(res.status).toBe(400);
  });
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test settings/__tests__/route`
Expected: FAIL.

- [ ] **Step 3: 라우트 수정**

`settings/route.ts`:
- `@campfire/shared` import에 `CaptureScheduleSchema`가 이미 있음(없으면 추가).
- `Body` 인터페이스에 `recordingSchedule?: unknown;` 추가.
- `cameraCaptureManualHolidays` 검증 블록 아래에 추가:
```ts
  if (body.recordingSchedule !== undefined) {
    const parsed = CaptureScheduleSchema.safeParse(body.recordingSchedule);
    if (!parsed.success) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '녹화 스케줄 형식 오류' } }, { status: 400 });
    }
    update['recordingSchedule'] = parsed.data;
  }
```
- 응답 `data.class`에 `cameraCaptureManualHolidays: ...,` 아래 추가:
```ts
        recordingSchedule: updated.recordingSchedule,
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test settings/__tests__/route`
Expected: PASS. `pnpm --filter @campfire/web typecheck` 통과.

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/settings/route.ts" "apps/web/src/app/api/v1/classes/[classId]/settings/__tests__/route.test.ts"
git commit -m "feat: 설정 PATCH에 recordingSchedule 검증/저장 추가"
```

---

## Task 5: 웹 webhook — 녹화 시작 게이팅

**Files:**
- Modify: `apps/web/src/app/api/v1/livekit/webhook/route.ts` (maybeStartRecording, ~line 200-214)

- [ ] **Step 1: 시작 게이팅 구현**

`webhook/route.ts` 상단 import에 추가:
```ts
import { isOutsideRecordingWindow } from '@campfire/shared';
```
`maybeStartRecording`에서 `if (!(await isRecordingEnabled())) return;` 아래, `await startRoomRecordingIfNeeded(...)` 위에 추가:
```ts
  // 클래스가 녹화 시간창을 설정했고 지금이 창 밖이면 시작하지 않음(빈/깨진 스케줄은 기존대로 허용).
  const cls = await prisma.class.findUnique({ where: { id: classId }, select: { recordingSchedule: true } });
  if (isOutsideRecordingWindow(cls?.recordingSchedule, new Date())) {
    console.log(`[recording] start skipped — outside schedule window: ${classId}`);
    return;
  }
```

- [ ] **Step 2: 타입체크·린트 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 에러 없음. (maybeStartRecording은 WebhookReceiver 의존이라 단위테스트는 생략 — 게이팅 판정 로직 `isOutsideRecordingWindow`는 Task 1에서 커버됨. DB 조회 실패 시 `cls?.`로 undefined→false→기존 허용.)

- [ ] **Step 3: 커밋**

```bash
git add "apps/web/src/app/api/v1/livekit/webhook/route.ts"
git commit -m "feat: 녹화 시작을 클래스 시간창으로 게이팅"
```

---

## Task 6: api 크론 — 시간창 종료 시 자동 stopEgress

**Files:**
- Create: `apps/api/src/scheduler/recording-schedule-stop.ts`
- Create: `apps/api/src/scheduler/recording-schedule-stop.test.ts`
- Modify: `apps/api/src/server.ts` (import + init 호출)

- [ ] **Step 1: 실패 테스트 작성(순수 선별 함수)**

`apps/api/src/scheduler/recording-schedule-stop.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { selectRecordingsToStop } from './recording-schedule-stop.js';

const thu14 = new Date('2026-05-28T05:00:00Z'); // 목 14:00 KST

describe('selectRecordingsToStop', () => {
  it('스케줄 창이 끝난 녹화만 추린다', () => {
    const rows = [
      { id: 'r1', egressId: 'e1', class: { recordingSchedule: [{ days: [4], start: '10:00', end: '13:00' }] } }, // 끝남 → stop
      { id: 'r2', egressId: 'e2', class: { recordingSchedule: [{ days: [4], start: '13:00', end: '18:00' }] } }, // 창 안 → 유지
      { id: 'r3', egressId: 'e3', class: { recordingSchedule: [] } },                                            // 무스케줄 → 유지
      { id: 'r4', egressId: 'e4', class: { recordingSchedule: 'broken' } },                                      // 깨짐 → 유지
    ];
    expect(selectRecordingsToStop(rows, thu14)).toEqual([{ id: 'r1', egressId: 'e1' }]);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/api test recording-schedule-stop`
Expected: FAIL — export 없음.

- [ ] **Step 3: 구현 작성**

`apps/api/src/scheduler/recording-schedule-stop.ts`:
```ts
import { EgressClient } from 'livekit-server-sdk';
import { isOutsideRecordingWindow } from '@campfire/shared';
import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';

interface ActiveRecordingRow {
  id: string;
  egressId: string;
  class: { recordingSchedule: unknown };
}

/** 시간창이 끝난(창 밖) 녹화만. 순수 함수(테스트용). */
export function selectRecordingsToStop(rows: ActiveRecordingRow[], nowUtc: Date): { id: string; egressId: string }[] {
  return rows
    .filter((r) => isOutsideRecordingWindow(r.class?.recordingSchedule, nowUtc))
    .map((r) => ({ id: r.id, egressId: r.egressId }));
}

/**
 * 매 1분 — ACTIVE/STARTING 녹화 중 클래스 시간창이 끝난 것을 자동 종료.
 * stopEgress는 apps/api에서 직접(기존 attendance-probe와 동일하게 LIVEKIT env 사용).
 * DB 최종화(endedAt/status)는 기존 egress_ended webhook(web)이 처리 — endReason 보존.
 */
async function runRecordingScheduleStop(): Promise<{ checked: number; stopped: number }> {
  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];
  const url = process.env['LIVEKIT_URL'] || process.env['LIVEKIT_HOST'];
  if (!apiKey || !apiSecret || !url) {
    // eslint-disable-next-line no-console
    console.warn('[recording-stop] LIVEKIT env missing — skip');
    return { checked: 0, stopped: 0 };
  }

  const rows = await prisma.recording.findMany({
    where: { status: { in: ['STARTING', 'ACTIVE'] } },
    select: { id: true, egressId: true, class: { select: { recordingSchedule: true } } },
  });
  const targets = selectRecordingsToStop(rows as unknown as ActiveRecordingRow[], new Date());
  if (targets.length === 0) return { checked: rows.length, stopped: 0 };

  const client = new EgressClient(url.replace(/^ws/, 'http'), apiKey, apiSecret);
  let stopped = 0;
  for (const t of targets) {
    try {
      await prisma.recording.update({ where: { id: t.id }, data: { endReason: 'SCHEDULE' } });
      await client.stopEgress(t.egressId);
      stopped++;
      // eslint-disable-next-line no-console
      console.log(`[recording-stop] auto-stopped egress=${t.egressId} (schedule end)`);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[recording-stop] stopEgress failed egress=${t.egressId}:`, err instanceof Error ? err.message : String(err));
    }
  }
  return { checked: rows.length, stopped };
}

export async function initRecordingScheduleStop(): Promise<void> {
  await registerCron({
    name: 'recording-schedule-stop',
    expression: '* * * * *',
    description: '강의 녹화 시간창 종료 시 자동 stopEgress (1분)',
    fn: runRecordingScheduleStop,
  });
  // eslint-disable-next-line no-console
  console.log('[recording-stop] registered every 1 min');
}
```

- [ ] **Step 4: server.ts 등록**

`apps/api/src/server.ts` import 영역(`initAttendancePipelineProbe` import 옆)에 추가:
```ts
import { initRecordingScheduleStop } from './scheduler/recording-schedule-stop.js';
```
init 호출부(`await initAttendancePipelineProbe();` 아래, line ~234)에 추가:
```ts
    await initRecordingScheduleStop();
```

- [ ] **Step 5: 통과 확인**

Run: `pnpm --filter @campfire/api test recording-schedule-stop`
Expected: PASS. `pnpm --filter @campfire/api typecheck` 통과(ignore unrelated pre-existing).

- [ ] **Step 6: 커밋**

```bash
git add apps/api/src/scheduler/recording-schedule-stop.ts apps/api/src/scheduler/recording-schedule-stop.test.ts apps/api/src/server.ts
git commit -m "feat(api): 녹화 시간창 종료 시 자동 stopEgress 크론"
```

---

## Task 7: 공용 `ScheduleRulesEditor` 추출 (캡쳐 UI 리팩터)

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ScheduleRulesEditor.tsx`
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/CameraCaptureScheduleSection.tsx`

- [ ] **Step 1: 공용 컴포넌트 작성**

`ScheduleRulesEditor.tsx` — 캡쳐 섹션의 규칙 목록부(요일칩 + 시간창 + 추가/삭제 + STARTER_RULE)를 그대로 옮긴다:
```tsx
'use client';

import type { CaptureScheduleRule } from '@campfire/shared';

const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];
export const STARTER_RULE: CaptureScheduleRule = { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' };

interface Props {
  rules: CaptureScheduleRule[];
  onChange: (v: CaptureScheduleRule[]) => void;
}

export function ScheduleRulesEditor({ rules, onChange }: Props) {
  function updateRule(i: number, patch: Partial<CaptureScheduleRule>) {
    onChange(rules.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }
  function toggleDay(i: number, day: number) {
    const r = rules[i]!;
    const days = r.days.includes(day) ? r.days.filter((d) => d !== day) : [...r.days, day].sort((a, b) => a - b);
    updateRule(i, { days });
  }
  return (
    <>
      {rules.map((rule, i) => (
        <div key={i} className="space-y-2 rounded-md bg-zinc-900/50 p-2.5">
          <div className="flex flex-wrap gap-1">
            {DAY_LABELS.map((label, d) => (
              <button key={d} type="button" onClick={() => toggleDay(i, d)}
                className={`h-7 w-7 rounded text-xs ${rule.days.includes(d) ? 'bg-orange-600 text-white' : 'bg-zinc-700 text-zinc-400'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input type="time" value={rule.start} onChange={(e) => updateRule(i, { start: e.target.value })}
              className="rounded bg-zinc-800 px-2 py-1 text-sm text-white" />
            <span className="text-zinc-500">~</span>
            <input type="time" value={rule.end} onChange={(e) => updateRule(i, { end: e.target.value })}
              className="rounded bg-zinc-800 px-2 py-1 text-sm text-white" />
            <button type="button" onClick={() => onChange(rules.filter((_, idx) => idx !== i))}
              className="ml-auto rounded px-2 py-1 text-xs text-zinc-400 hover:text-red-300">삭제</button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...rules, { ...STARTER_RULE }])}
        className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600">+ 시간대 추가</button>
    </>
  );
}
```

- [ ] **Step 2: 캡쳐 섹션이 공용 컴포넌트를 쓰도록 교체**

`CameraCaptureScheduleSection.tsx`:
- import 추가: `import { ScheduleRulesEditor, STARTER_RULE } from './ScheduleRulesEditor';`
- 파일 상단의 로컬 `DAY_LABELS`·`STARTER_RULE` 선언과 `updateRule`/`toggleDay` 함수 제거(공용으로 이동).
- `toggleEnabled`의 `onScheduleChange([{ ...STARTER_RULE }])`는 import한 `STARTER_RULE` 사용(동일).
- JSX에서 규칙 목록(`{schedule.map(...)}`)과 "+ 시간대 추가" 버튼을 다음으로 교체:
```tsx
          <ScheduleRulesEditor rules={schedule} onChange={onScheduleChange} />
```
- 기존 동작·스타일 동일해야 함(공휴일·마스터 체크박스 부분은 그대로 유지).

- [ ] **Step 3: 타입체크·린트·기존 회귀 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 에러 없음. (캡쳐 섹션 동작 불변 — 시각적 회귀는 배포 후 스모크로 확인.)

- [ ] **Step 4: 커밋**

```bash
git add "apps/web/src/components/ui/ClassSettingsModal/tabs/ScheduleRulesEditor.tsx" "apps/web/src/components/ui/ClassSettingsModal/tabs/CameraCaptureScheduleSection.tsx"
git commit -m "refactor: 스케줄 규칙 편집부 공용 ScheduleRulesEditor로 추출"
```

---

## Task 8: 녹화 스케줄 UI 섹션 + GeneralTab 연결

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/RecordingScheduleSection.tsx`
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx`

- [ ] **Step 1: 녹화 섹션 컴포넌트 작성**

`RecordingScheduleSection.tsx`:
```tsx
'use client';

import type { CaptureScheduleRule } from '@campfire/shared';
import { ScheduleRulesEditor } from './ScheduleRulesEditor';

interface Props {
  schedule: CaptureScheduleRule[];
  onScheduleChange: (v: CaptureScheduleRule[]) => void;
}

export function RecordingScheduleSection({ schedule, onScheduleChange }: Props) {
  return (
    <div>
      <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">강의 녹화 시간</label>
      <div className="space-y-3 rounded-lg bg-[#2c2e35] p-3">
        <p className="text-[11px] text-zinc-500">
          비워두면 기존처럼 방이 비면 녹화가 종료됩니다. 시간대를 넣으면 그 창에서만 녹화하고, 창이 끝나면 자동으로 종료합니다.
        </p>
        <ScheduleRulesEditor rules={schedule} onChange={onScheduleChange} />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: GeneralTab 연결**

`GeneralTab.tsx`:
- import 추가: `import { RecordingScheduleSection } from './RecordingScheduleSection';`
- 상태 추가(다른 camera 상태 옆):
```ts
  const [recordingSchedule, setRecordingSchedule] = useState<CaptureScheduleRule[]>([]);
```
- 로드 effect에 추가:
```ts
    setRecordingSchedule(data.recordingSchedule ?? []);
```
- `update({...})` 호출에 추가:
```ts
        recordingSchedule,
```
- `<CameraCaptureScheduleSection .../>` 컴포넌트 바로 아래에 추가:
```tsx
      <RecordingScheduleSection schedule={recordingSchedule} onScheduleChange={setRecordingSchedule} />
```

- [ ] **Step 3: 타입체크·린트 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 에러 없음.

- [ ] **Step 4: 커밋**

```bash
git add "apps/web/src/components/ui/ClassSettingsModal/tabs/RecordingScheduleSection.tsx" "apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx"
git commit -m "feat: 설정에 강의 녹화 시간 섹션 추가"
```

---

## Task 9: 전체 검증

- [ ] **Step 1: 전체 typecheck + 변경 패키지 테스트**

```
pnpm typecheck                                   # 전 패키지 exit 0
pnpm --filter @campfire/shared test              # recording-schedule 포함 통과
pnpm --filter @campfire/api test recording-schedule-stop
pnpm --filter @campfire/web test settings/__tests__/route
pnpm --filter @campfire/shared lint && pnpm --filter @campfire/web lint && pnpm --filter @campfire/api lint
```
Expected: 신규/변경 테스트 통과, lint 0 errors. (전체 `pnpm test`는 DATABASE_URL 필요한 통합 스위트가 기존 환경상 실패하므로 위 타깃으로 검증.)

- [ ] **Step 2: 빌드**

Run: `pnpm build`
Expected: 4/4 성공.

---

## 배포 메모 (구현 후, 오너 승인 필요)

- 마이그레이션 `recording_schedule`는 deploy [6/9]에서 적용(컬럼 추가만, 기존 동작 불변).
- apps/api 크론(1분)·apps/web webhook 게이팅은 컨테이너 재배포로 반영.
- 배포 후 운영 스모크: ① 설정 일반탭에 "강의 녹화 시간" 섹션 렌더·저장, ② 현재 시각 포함 창 설정 후 강의 방에서 카메라 켜면 녹화 시작되는지, ③ 창 종료 시각 지나면 1분 내 자동 종료(api 로그 `[recording-stop] auto-stopped` + Recording.endReason='SCHEDULE')되는지, ④ 창 밖에서 카메라 켜면 녹화 시작 안 되는지.
- ⚠️ LiveKit egress 종료/시작 게이팅 = Review Gate. 테스트 클래스(cls-backend-5)로 먼저 검증.
