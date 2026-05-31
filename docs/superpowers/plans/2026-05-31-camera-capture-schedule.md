# 카메라 자동 캡쳐 스케줄·공휴일 제외 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 클래스별 카메라 자동 캡쳐를 on/off에서 요일·다중 시간창 스케줄 + 공휴일 제외까지 확장한다. 캡쳐는 명시적으로 설정된 스케줄 안에서만 일어난다.

**Architecture:** 순수 평가 함수 `isCaptureActiveNow`(packages/shared)를 서버 크론·업로드 라우트가 공유. 크론은 넓은 창(06:00–23:50)으로 돌며 클래스별 평가 후 활성 클래스 id만 broadcast하고, 클라이언트는 자기 클래스가 포함될 때만 캡쳐. 한국 공휴일은 shared 상수.

**Tech Stack:** Next.js 14 API Routes, Prisma/PostgreSQL(jsonb), Socket.io, node-cron(apps/api), Zod, Vitest. 설계: `docs/superpowers/specs/2026-05-31-camera-capture-schedule-design.md`.

**참고 — 워크트리 셋업(구현 시작 전 1회):** 이 워크트리에는 node_modules가 없다. 루트에서 `pnpm install` 실행(테스트·commit 훅 동작 위해 필수). 설치 후 베이스라인 확인: `pnpm --filter @campfire/shared test` 통과.

**커밋 규칙:** Conventional Commits. subject(type 뒤 본문)는 **한글로 시작**(commitlint가 대문자 라틴 시작 거부). 본문 줄 100자 이하.

---

## File Structure

| 파일 | 책임 |
|---|---|
| `packages/shared/src/korean-holidays.ts` (신규) | 한국 공휴일 날짜 Set 상수 |
| `packages/shared/src/camera-capture-schedule.ts` (신규) | `CaptureScheduleRule` 타입·Zod 스키마·`isCaptureActiveNow` 평가 함수 |
| `packages/shared/src/index.ts` | 위 둘 re-export |
| `packages/shared/src/contracts/index.ts` | `ClassDto`에 3필드 추가 |
| `prisma/schema.prisma` | Class 모델 1변경+3신규 필드 |
| `prisma/migrations/<ts>_camera_capture_schedule/migration.sql` (신규) | 컬럼 추가 + 기존 enabled=false |
| `apps/web/src/app/api/v1/classes/[classId]/route.ts` | GET 응답에 3필드 |
| `apps/web/src/app/api/v1/classes/[classId]/settings/route.ts` | PATCH 검증·저장·응답 |
| `apps/web/src/app/api/v1/camera-captures/route.ts` | 업로드 스케줄 이중검증 |
| `apps/api/src/scheduler/camera-capture-trigger.ts` | 창 확대 + 클래스별 활성 평가 |
| `apps/web/src/features/camera/hooks/useCameraCapture.ts` | `activeClassIds` 게이트 |
| `apps/web/src/components/ui/ClassSettingsModal/tabs/CameraCaptureScheduleSection.tsx` (신규) | 스케줄·공휴일 UI |
| `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx` | 위 섹션 연결 |

---

## Task 1: 한국 공휴일 상수 (shared)

**Files:**
- Create: `packages/shared/src/korean-holidays.ts`
- Create: `packages/shared/src/korean-holidays.test.ts`
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: 실패 테스트 작성**

`packages/shared/src/korean-holidays.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { KOREAN_HOLIDAYS } from './korean-holidays';

describe('KOREAN_HOLIDAYS', () => {
  it('신정·설날·추석·성탄절을 포함한다', () => {
    expect(KOREAN_HOLIDAYS.has('2026-01-01')).toBe(true);
    expect(KOREAN_HOLIDAYS.has('2026-02-17')).toBe(true); // 설날
    expect(KOREAN_HOLIDAYS.has('2026-09-25')).toBe(true); // 추석
    expect(KOREAN_HOLIDAYS.has('2026-12-25')).toBe(true);
  });
  it('평일은 포함하지 않는다', () => {
    expect(KOREAN_HOLIDAYS.has('2026-01-02')).toBe(false);
  });
  it('YYYY-MM-DD 형식만 담는다', () => {
    for (const d of KOREAN_HOLIDAYS) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/shared test korean-holidays`
Expected: FAIL — `Cannot find module './korean-holidays'`.

- [ ] **Step 3: 상수 작성**

`packages/shared/src/korean-holidays.ts`:
```ts
/**
 * 한국 공휴일(관공서 공휴일에 관한 규정 기준, 대체공휴일·음력 포함).
 * 카메라 자동 캡쳐 "공휴일 제외"에서 사용. KST 기준 YYYY-MM-DD.
 * 연 1회 PR로 갱신 — 배포 필요.
 */
export const KOREAN_HOLIDAYS: ReadonlySet<string> = new Set<string>([
  // 2026
  '2026-01-01', // 신정
  '2026-02-16', '2026-02-17', '2026-02-18', // 설날 연휴
  '2026-03-01', // 삼일절
  '2026-03-02', // 삼일절 대체공휴일(3/1 일)
  '2026-05-05', // 어린이날
  '2026-05-24', // 부처님오신날(음력 4/8)
  '2026-05-25', // 부처님오신날 대체공휴일(5/24 일)
  '2026-06-03', // 제9회 전국동시지방선거
  '2026-06-06', // 현충일
  '2026-08-15', // 광복절
  '2026-08-17', // 광복절 대체공휴일(8/15 토)
  '2026-09-24', '2026-09-25', '2026-09-26', // 추석 연휴
  '2026-10-03', // 개천절
  '2026-10-05', // 개천절 대체공휴일(10/3 토)
  '2026-10-09', // 한글날
  '2026-12-25', // 성탄절
  // 2027
  '2027-01-01', // 신정
  '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', // 설날 연휴(설날 2/7)
  '2027-03-01', // 삼일절
  '2027-05-05', // 어린이날
  '2027-05-13', // 부처님오신날(음력 4/8)
  '2027-06-06', // 현충일
  '2027-08-15', // 광복절
  '2027-08-16', // 광복절 대체공휴일(8/15 일)
  '2027-09-14', '2027-09-15', '2027-09-16', // 추석 연휴(추석 9/15)
  '2027-10-03', // 개천절
  '2027-10-04', // 개천절 대체공휴일(10/3 일)
  '2027-10-09', // 한글날
  '2027-10-11', // 한글날 대체공휴일(10/9 토)
  '2027-12-25', // 성탄절
]);
```

`packages/shared/src/index.ts` 끝에 추가:
```ts
export { KOREAN_HOLIDAYS } from './korean-holidays';
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/shared test korean-holidays`
Expected: PASS (3 tests).

- [ ] **Step 5: 공휴일 날짜 정확성 검증 (필수)**

위 날짜들은 best-effort다. 공공데이터포털 "특일정보(getRestDeInfo)" 또는 관공서 공휴일 규정 등 **권위 있는 출처와 2026·2027 전체 대조**하고, 음력 공휴일(설날·부처님오신날·추석)과 대체공휴일을 보정한다. 틀린 날짜는 캡쳐 누락/오캡쳐로 직결되므로 반드시 확인. 보정 시 테스트의 대표 날짜도 함께 갱신.

- [ ] **Step 6: 커밋**

```bash
git add packages/shared/src/korean-holidays.ts packages/shared/src/korean-holidays.test.ts packages/shared/src/index.ts
git commit -m "feat(shared): 한국 공휴일 상수 추가(2026-2027)"
```

---

## Task 2: 스케줄 타입·Zod 스키마·평가 함수 (shared)

**Files:**
- Create: `packages/shared/src/camera-capture-schedule.ts`
- Create: `packages/shared/src/camera-capture-schedule.test.ts`
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: 실패 테스트 작성**

`packages/shared/src/camera-capture-schedule.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { isCaptureActiveNow, CaptureScheduleSchema, type CaptureScheduleRule } from './camera-capture-schedule';

// 기준 시각 헬퍼: KST 시각/요일을 UTC Date로. (KST = UTC+9)
// 예) 2026-05-28(목) 14:00 KST = 2026-05-28T05:00:00Z
const kst = (iso: string) => new Date(new Date(`${iso}+09:00`).toISOString());

const weekdayRule: CaptureScheduleRule[] = [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }];

describe('isCaptureActiveNow', () => {
  it('빈 스케줄이면 false', () => {
    expect(isCaptureActiveNow([], false, [], kst('2026-05-28T14:00:00'))).toBe(false);
    expect(isCaptureActiveNow(null, false, null, kst('2026-05-28T14:00:00'))).toBe(false);
  });
  it('창 안(목 14:00)이면 true', () => {
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-28T14:00:00'))).toBe(true);
  });
  it('창 밖(목 08:00)이면 false', () => {
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-28T08:00:00'))).toBe(false);
  });
  it('end는 배타적(18:00 정각이면 false)', () => {
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-28T18:00:00'))).toBe(false);
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-28T17:50:00'))).toBe(true);
  });
  it('요일 불일치(토요일)면 false', () => {
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-30T14:00:00'))).toBe(false);
  });
  it('점심 갭: 두 규칙으로 12:30 제외', () => {
    const lunch: CaptureScheduleRule[] = [
      { days: [4], start: '09:00', end: '12:00' },
      { days: [4], start: '13:00', end: '18:00' },
    ];
    expect(isCaptureActiveNow(lunch, false, [], kst('2026-05-28T12:30:00'))).toBe(false);
    expect(isCaptureActiveNow(lunch, false, [], kst('2026-05-28T11:30:00'))).toBe(true);
    expect(isCaptureActiveNow(lunch, false, [], kst('2026-05-28T14:00:00'))).toBe(true);
  });
  it('공휴일 제외 on이면 공휴일(설날)엔 false', () => {
    // 2026-02-17(화) = 설날
    expect(isCaptureActiveNow(weekdayRule, true, [], kst('2026-02-17T14:00:00'))).toBe(false);
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-02-17T14:00:00'))).toBe(true);
  });
  it('수동 제외일이면 false(제외 on일 때만)', () => {
    expect(isCaptureActiveNow(weekdayRule, true, ['2026-05-28'], kst('2026-05-28T14:00:00'))).toBe(false);
    expect(isCaptureActiveNow(weekdayRule, false, ['2026-05-28'], kst('2026-05-28T14:00:00'))).toBe(true);
  });
  it('KST 자정 경계: 14:55Z=23:55 목 true, 15:05Z=00:05 금 false(금 새벽)', () => {
    const lateThu: CaptureScheduleRule[] = [{ days: [4], start: '23:00', end: '23:59' }];
    expect(isCaptureActiveNow(lateThu, false, [], new Date('2026-05-28T14:55:00Z'))).toBe(true);
    expect(isCaptureActiveNow(lateThu, false, [], new Date('2026-05-28T15:05:00Z'))).toBe(false);
  });
  it('malformed 스케줄은 안전하게 false', () => {
    expect(isCaptureActiveNow('nope' as unknown as null, false, [], kst('2026-05-28T14:00:00'))).toBe(false);
  });
});

describe('CaptureScheduleSchema', () => {
  it('정상 규칙 통과', () => {
    expect(CaptureScheduleSchema.safeParse(weekdayRule).success).toBe(true);
  });
  it('잘못된 시각 거부', () => {
    expect(CaptureScheduleSchema.safeParse([{ days: [1], start: '25:00', end: '26:00' }]).success).toBe(false);
  });
  it('days 범위 밖 거부', () => {
    expect(CaptureScheduleSchema.safeParse([{ days: [7], start: '09:00', end: '18:00' }]).success).toBe(false);
  });
  it('start>=end 거부', () => {
    expect(CaptureScheduleSchema.safeParse([{ days: [1], start: '18:00', end: '09:00' }]).success).toBe(false);
  });
  it('빈 days 거부', () => {
    expect(CaptureScheduleSchema.safeParse([{ days: [], start: '09:00', end: '18:00' }]).success).toBe(false);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/shared test camera-capture-schedule`
Expected: FAIL — module not found.

- [ ] **Step 3: 구현 작성**

`packages/shared/src/camera-capture-schedule.ts`:
```ts
import { z } from 'zod';
import { KOREAN_HOLIDAYS } from './korean-holidays';

export interface CaptureScheduleRule {
  days: number[];   // 0(일)~6(토)
  start: string;    // "HH:MM"
  end: string;      // "HH:MM" (배타적, 같은 날)
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export const CaptureScheduleRuleSchema = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    start: z.string().regex(HHMM),
    end: z.string().regex(HHMM),
  })
  .refine((r) => r.start < r.end, { message: 'start는 end보다 앞이어야 합니다' });

export const CaptureScheduleSchema = z.array(CaptureScheduleRuleSchema).max(20);
export const ManualHolidaysSchema = z.array(z.string().regex(YMD)).max(60);

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function kstParts(nowUtc: Date): { dateStr: string; weekday: number; hhmm: string } {
  const kst = new Date(nowUtc.getTime() + KST_OFFSET_MS);
  return {
    dateStr: kst.toISOString().slice(0, 10), // YYYY-MM-DD (KST)
    weekday: kst.getUTCDay(),                 // shift 후 UTC getter → KST 요일
    hhmm: kst.toISOString().slice(11, 16),    // "HH:MM" (KST)
  };
}

/**
 * KST 기준 지금 캡쳐 스케줄이 활성인지. 마스터 on/off(cameraCaptureEnabled)는 호출부에서 AND.
 * - schedule 비어있음/형식불량 → false
 * - 공휴일 제외 on + (한국 공휴일 ∪ 수동 제외일)에 해당 → false
 * - 규칙 중 하나라도 (요일 일치 ∧ start ≤ HH:MM < end) → true
 */
export function isCaptureActiveNow(
  schedule: CaptureScheduleRule[] | null | undefined,
  excludeHolidays: boolean,
  manualHolidays: string[] | null | undefined,
  nowUtc: Date,
): boolean {
  const { dateStr, weekday, hhmm } = kstParts(nowUtc);
  if (excludeHolidays) {
    if (KOREAN_HOLIDAYS.has(dateStr)) return false;
    if (Array.isArray(manualHolidays) && manualHolidays.includes(dateStr)) return false;
  }
  if (!Array.isArray(schedule) || schedule.length === 0) return false;
  return schedule.some(
    (r) =>
      r != null &&
      Array.isArray(r.days) &&
      r.days.includes(weekday) &&
      typeof r.start === 'string' &&
      typeof r.end === 'string' &&
      r.start <= hhmm &&
      hhmm < r.end,
  );
}
```

`packages/shared/src/index.ts` 끝에 추가:
```ts
export {
  isCaptureActiveNow,
  CaptureScheduleSchema,
  CaptureScheduleRuleSchema,
  ManualHolidaysSchema,
  type CaptureScheduleRule,
} from './camera-capture-schedule';
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/shared test camera-capture-schedule`
Expected: PASS (전체 케이스).

- [ ] **Step 5: 커밋**

```bash
git add packages/shared/src/camera-capture-schedule.ts packages/shared/src/camera-capture-schedule.test.ts packages/shared/src/index.ts
git commit -m "feat(shared): 캡쳐 스케줄 평가 함수·Zod 스키마 추가"
```

---

## Task 3: Prisma 스키마 + 마이그레이션 (Review Gate)

**Files:**
- Modify: `prisma/schema.prisma:162`
- Create: `prisma/migrations/<timestamp>_camera_capture_schedule/migration.sql`

> **Review Gate:** Prisma 마이그레이션은 무단 적용 금지. 오프라인 생성만 하고, 적용은 deploy 단계에서 오너 승인하에. 워크트리엔 DB가 없으므로 `prisma migrate diff`로 SQL을 오프라인 생성한다.

- [ ] **Step 1: 스키마 수정**

`prisma/schema.prisma`의 `cameraCaptureEnabled` 줄(162)을 아래로 교체:
```prisma
  cameraCaptureEnabled         Boolean  @default(false) @map("camera_capture_enabled")
  cameraCaptureSchedule        Json     @default("[]") @map("camera_capture_schedule")
  cameraCaptureExcludeHolidays Boolean  @default(false) @map("camera_capture_exclude_holidays")
  cameraCaptureManualHolidays  Json     @default("[]") @map("camera_capture_manual_holidays")
```

- [ ] **Step 2: 스키마 유효성 확인**

Run: `pnpm --filter @campfire/db prisma validate` (또는 루트 `npx prisma validate --schema prisma/schema.prisma`)
Expected: "The schema ... is valid".

- [ ] **Step 3: 마이그레이션 SQL 오프라인 생성**

타임스탬프 디렉터리 생성(예 `20260531120000_camera_capture_schedule`) 후:
```bash
npx prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --script > prisma/migrations/20260531120000_camera_capture_schedule/migration.sql
```
생성 결과에 아래 4개 ALTER가 포함돼야 한다(없으면 수기 보정):
```sql
ALTER TABLE "classes" ALTER COLUMN "camera_capture_enabled" SET DEFAULT false;
ALTER TABLE "classes" ADD COLUMN "camera_capture_schedule" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "classes" ADD COLUMN "camera_capture_exclude_holidays" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "classes" ADD COLUMN "camera_capture_manual_holidays" JSONB NOT NULL DEFAULT '[]';
```

- [ ] **Step 4: 기존 클래스 OFF 초기화 구문 추가**

`migration.sql` **맨 끝**에 수기로 추가(하위호환 없음 — 기존 전 클래스 캡쳐 중단):
```sql
-- 기존 클래스는 모두 캡쳐 OFF로 초기화(스케줄 미설정 = 캡쳐 안 함)
UPDATE "classes" SET "camera_capture_enabled" = false;
```

- [ ] **Step 5: Prisma Client 재생성**

Run: `npx prisma generate --schema prisma/schema.prisma`
Expected: 성공. 이후 `Class` 타입에 새 필드 존재.

- [ ] **Step 6: 커밋**

```bash
git add prisma/schema.prisma prisma/migrations/20260531120000_camera_capture_schedule/migration.sql
git commit -m "feat(db): 카메라 캡쳐 스케줄·공휴일 컬럼 추가, 기본 OFF"
```

---

## Task 4: ClassDto 확장 (contracts + GET 라우트)

**Files:**
- Modify: `packages/shared/src/contracts/index.ts:78-92`
- Modify: `apps/web/src/app/api/v1/classes/[classId]/route.ts:25-41`

- [ ] **Step 1: ClassDto에 필드 추가**

`packages/shared/src/contracts/index.ts` 상단 import 영역에 추가:
```ts
import type { CaptureScheduleRule } from '../camera-capture-schedule';
```
`ClassDto`의 `cameraCaptureEnabled: boolean;` 바로 아래에 추가:
```ts
  cameraCaptureSchedule: CaptureScheduleRule[];
  cameraCaptureExcludeHolidays: boolean;
  cameraCaptureManualHolidays: string[];
```

- [ ] **Step 2: GET 라우트 응답 확장**

`apps/web/src/app/api/v1/classes/[classId]/route.ts`의 `data` 객체에서 `cameraCaptureEnabled: cls.cameraCaptureEnabled,` 아래에 추가:
```ts
      cameraCaptureSchedule: (cls.cameraCaptureSchedule ?? []) as unknown as import('@campfire/shared').CaptureScheduleRule[],
      cameraCaptureExcludeHolidays: cls.cameraCaptureExcludeHolidays,
      cameraCaptureManualHolidays: (cls.cameraCaptureManualHolidays ?? []) as unknown as string[],
```

- [ ] **Step 3: 타입체크 통과 확인**

Run: `pnpm --filter @campfire/shared typecheck && pnpm --filter @campfire/web typecheck`
Expected: 에러 없음.

- [ ] **Step 4: 커밋**

```bash
git add packages/shared/src/contracts/index.ts apps/web/src/app/api/v1/classes/[classId]/route.ts
git commit -m "feat: ClassDto·클래스 GET에 캡쳐 스케줄 필드 노출"
```

---

## Task 5: 설정 PATCH 검증·저장·응답

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/settings/route.ts`
- Create: `apps/web/src/app/api/v1/classes/[classId]/settings/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/app/api/v1/classes/[classId]/settings/__tests__/route.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockEmitter } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    class: { update: vi.fn() },
  },
  mockEmitter: { to: vi.fn(() => ({ emit: vi.fn() })) },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: () => Promise.resolve(mockEmitter) }));
import { PATCH } from '../route';

const params = Promise.resolve({ classId: 'c1' });
function req(body: unknown): Request {
  return new Request('http://x', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

describe('PATCH settings — 캡쳐 스케줄 검증', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } });
    mockPrisma.enrollment.findMany.mockResolvedValue([]);
    mockPrisma.class.update.mockResolvedValue({
      id: 'c1', name: 'n', description: null, isArchived: false,
      brandingMode: 'inherit', brandingText: null, brandingImage: null, homepageUrl: null,
      cameraCaptureEnabled: true,
      cameraCaptureSchedule: [{ days: [1], start: '09:00', end: '18:00' }],
      cameraCaptureExcludeHolidays: true,
      cameraCaptureManualHolidays: ['2026-06-15'],
      createdAt: new Date(), updatedAt: new Date(),
    });
  });

  it('정상 스케줄 저장 + 응답에 필드 포함', async () => {
    const res = await PATCH(req({
      cameraCaptureSchedule: [{ days: [1], start: '09:00', end: '18:00' }],
      cameraCaptureExcludeHolidays: true,
      cameraCaptureManualHolidays: ['2026-06-15'],
    }), { params });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.class.cameraCaptureSchedule).toEqual([{ days: [1], start: '09:00', end: '18:00' }]);
    expect(json.data.class.cameraCaptureExcludeHolidays).toBe(true);
    expect(mockPrisma.class.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ cameraCaptureExcludeHolidays: true }) }),
    );
  });

  it('잘못된 시각 스케줄은 400', async () => {
    const res = await PATCH(req({ cameraCaptureSchedule: [{ days: [1], start: '25:00', end: '26:00' }] }), { params });
    expect(res.status).toBe(400);
    expect(mockPrisma.class.update).not.toHaveBeenCalled();
  });

  it('잘못된 제외일 형식은 400', async () => {
    const res = await PATCH(req({ cameraCaptureManualHolidays: ['2026/06/15'] }), { params });
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test settings/__tests__/route`
Expected: FAIL — 400 미발생 / 응답에 필드 없음.

- [ ] **Step 3: 라우트 수정**

`settings/route.ts` 상단 import에 추가:
```ts
import { CaptureScheduleSchema, ManualHolidaysSchema } from '@campfire/shared';
```
`Body` 인터페이스에 필드 추가:
```ts
  cameraCaptureSchedule?: unknown;
  cameraCaptureExcludeHolidays?: unknown;
  cameraCaptureManualHolidays?: unknown;
```
`cameraCaptureEnabled` 검증 블록(82-87) **아래**에 추가:
```ts
  if (body.cameraCaptureSchedule !== undefined) {
    const parsed = CaptureScheduleSchema.safeParse(body.cameraCaptureSchedule);
    if (!parsed.success) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '캡쳐 스케줄 형식 오류' } }, { status: 400 });
    }
    update['cameraCaptureSchedule'] = parsed.data;
  }
  if (body.cameraCaptureExcludeHolidays !== undefined) {
    if (typeof body.cameraCaptureExcludeHolidays !== 'boolean') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'cameraCaptureExcludeHolidays은 boolean' } }, { status: 400 });
    }
    update['cameraCaptureExcludeHolidays'] = body.cameraCaptureExcludeHolidays;
  }
  if (body.cameraCaptureManualHolidays !== undefined) {
    const parsed = ManualHolidaysSchema.safeParse(body.cameraCaptureManualHolidays);
    if (!parsed.success) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '제외일 형식 오류(YYYY-MM-DD)' } }, { status: 400 });
    }
    update['cameraCaptureManualHolidays'] = parsed.data;
  }
```
응답 `data.class` 객체(126-139)의 `cameraCaptureEnabled: updated.cameraCaptureEnabled,` 아래에 추가:
```ts
        cameraCaptureSchedule: updated.cameraCaptureSchedule,
        cameraCaptureExcludeHolidays: updated.cameraCaptureExcludeHolidays,
        cameraCaptureManualHolidays: updated.cameraCaptureManualHolidays,
```
(broadcast payload는 변경하지 않는다 — 스케줄은 서버 크론이 다음 틱에 자동 반영하므로 클라 전파 불필요.)

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test settings/__tests__/route`
Expected: PASS (3 tests).

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/settings/route.ts" "apps/web/src/app/api/v1/classes/[classId]/settings/__tests__/route.test.ts"
git commit -m "feat: 설정 PATCH에 캡쳐 스케줄·공휴일 검증/저장 추가"
```

---

## Task 6: 업로드 라우트 스케줄 이중검증

**Files:**
- Modify: `apps/web/src/app/api/v1/camera-captures/route.ts:86-93`
- Modify: `apps/web/src/app/api/v1/camera-captures/__tests__/route.test.ts`

- [ ] **Step 1: 기존 테스트 갱신 + 실패 테스트 추가**

`apps/web/src/app/api/v1/camera-captures/__tests__/route.test.ts` 수정:
- 파일 상단 import에 `vi` 외 `afterEach` 추가(없으면).
- `beforeEach` 안의 `mockPrisma.class.findUnique.mockResolvedValue(...)`를 아래로 교체(스케줄 필드 포함 + 활성 시각 고정):
```ts
    vi.setSystemTime(new Date('2026-05-28T05:00:00Z')); // 목 14:00 KST
    mockPrisma.class.findUnique.mockResolvedValue({
      cameraCaptureEnabled: true,
      cameraCaptureSchedule: [{ days: [4], start: '09:00', end: '18:00' }],
      cameraCaptureExcludeHolidays: false,
      cameraCaptureManualHolidays: [],
    });
```
- `beforeEach` 시작에 `vi.useFakeTimers();` 추가, 파일에 afterEach 추가:
```ts
  afterEach(() => { vi.useRealTimers(); });
```
- 새 테스트 추가:
```ts
  it('스케줄 창 밖이면 403 CAPTURE_DISABLED', async () => {
    vi.setSystemTime(new Date('2026-05-28T23:00:00Z')); // 금 08:00 KST — 규칙은 목만
    const res = await POST(req(form()));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('CAPTURE_DISABLED');
    expect(mockPrisma.capture.create).not.toHaveBeenCalled();
  });
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test camera-captures/__tests__/route`
Expected: 새 테스트 FAIL(현재는 스케줄 무시하고 201).

- [ ] **Step 3: 라우트 수정**

`camera-captures/route.ts` 상단 import에 추가:
```ts
import { isCaptureActiveNow, type CaptureScheduleRule } from '@campfire/shared';
```
86-93의 class 조회·검증 블록을 아래로 교체:
```ts
  // 클래스 캡쳐 비활성 또는 현재 스케줄 창 밖이면 거부(클라 게이팅 우회 방지)
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: {
      cameraCaptureEnabled: true,
      cameraCaptureSchedule: true,
      cameraCaptureExcludeHolidays: true,
      cameraCaptureManualHolidays: true,
    },
  });
  const active = !!cls?.cameraCaptureEnabled && isCaptureActiveNow(
    (cls?.cameraCaptureSchedule ?? []) as unknown as CaptureScheduleRule[],
    !!cls?.cameraCaptureExcludeHolidays,
    (cls?.cameraCaptureManualHolidays ?? []) as unknown as string[],
    new Date(),
  );
  if (!active) {
    return NextResponse.json({ error: { code: 'CAPTURE_DISABLED', message: 'Camera capture not active for this class' } }, { status: 403 });
  }
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test camera-captures/__tests__/route`
Expected: PASS (기존 + 새 테스트).

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/api/v1/camera-captures/route.ts" "apps/web/src/app/api/v1/camera-captures/__tests__/route.test.ts"
git commit -m "feat: 캡쳐 업로드에 스케줄·공휴일 이중검증 추가"
```

---

## Task 7: 서버 크론 — 창 확대 + 클래스별 활성 평가

**Files:**
- Modify: `apps/api/src/scheduler/camera-capture-trigger.ts`
- Create: `apps/api/src/scheduler/camera-capture-trigger.test.ts`

- [ ] **Step 1: 실패 테스트 작성(순수 필터 함수)**

`apps/api/src/scheduler/camera-capture-trigger.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { selectActiveClassIds } from './camera-capture-trigger.js';

const thu14 = new Date('2026-05-28T05:00:00Z'); // 목 14:00 KST

describe('selectActiveClassIds', () => {
  it('스케줄 창 안 클래스만 추린다', () => {
    const classes = [
      { id: 'a', cameraCaptureSchedule: [{ days: [4], start: '09:00', end: '18:00' }], cameraCaptureExcludeHolidays: false, cameraCaptureManualHolidays: [] },
      { id: 'b', cameraCaptureSchedule: [{ days: [4], start: '18:00', end: '20:00' }], cameraCaptureExcludeHolidays: false, cameraCaptureManualHolidays: [] },
      { id: 'c', cameraCaptureSchedule: [], cameraCaptureExcludeHolidays: false, cameraCaptureManualHolidays: [] },
    ];
    expect(selectActiveClassIds(classes, thu14)).toEqual(['a']);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/api test camera-capture-trigger`
Expected: FAIL — `selectActiveClassIds` export 없음.

- [ ] **Step 3: 트리거 수정**

`apps/api/src/scheduler/camera-capture-trigger.ts` 전체를 아래로 교체:
```ts
import type { Server } from 'socket.io';
import { isCaptureActiveNow, type CaptureScheduleRule } from '@campfire/shared';
import { registerCron } from '../lib/cron-registry.js';
import { prisma } from '../lib/prisma.js';

interface ClassCaptureRow {
  id: string;
  cameraCaptureSchedule: unknown;
  cameraCaptureExcludeHolidays: boolean;
  cameraCaptureManualHolidays: unknown;
}

/** enabled 클래스 중 지금(KST) 스케줄 활성인 id만. 순수 함수(테스트용). */
export function selectActiveClassIds(classes: ClassCaptureRow[], nowUtc: Date): string[] {
  return classes
    .filter((c) =>
      isCaptureActiveNow(
        (c.cameraCaptureSchedule ?? []) as CaptureScheduleRule[],
        !!c.cameraCaptureExcludeHolidays,
        (c.cameraCaptureManualHolidays ?? []) as string[],
        nowUtc,
      ),
    )
    .map((c) => c.id);
}

/**
 * 카메라 자동 캡쳐 trigger — 매 10분 KST 06:00~23:50.
 * enabled+스케줄 활성 클래스만 추려 activeClassIds와 함께 broadcast.
 * spec: docs/superpowers/specs/2026-05-31-camera-capture-schedule-design.md
 */
export async function initCameraCaptureTrigger(io: Server): Promise<void> {
  await registerCron({
    name: 'camera-capture-trigger',
    expression: '0,10,20,30,40,50 6-23 * * *',
    description: '카메라 자동 캡쳐 — 매 10분 KST 06:00-23:50, 클래스별 스케줄 평가',
    fn: async () => {
      const now = new Date();
      const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
      const jobId = `cap-${kst.toISOString().slice(0, 16).replace(/[-T:]/g, '')}`;
      const classes = await prisma.class.findMany({
        where: { cameraCaptureEnabled: true },
        select: {
          id: true,
          cameraCaptureSchedule: true,
          cameraCaptureExcludeHolidays: true,
          cameraCaptureManualHolidays: true,
        },
      });
      const activeClassIds = selectActiveClassIds(classes as ClassCaptureRow[], now);
      if (activeClassIds.length === 0) {
        return { jobId, activeClasses: 0 };
      }
      io.emit('camera:capture-request', { jobId, timestamp: now.toISOString(), activeClassIds });
      // eslint-disable-next-line no-console
      console.log(`[camera-capture] emitted jobId=${jobId} activeClasses=${activeClassIds.length}`);
      return { jobId, activeClasses: activeClassIds.length };
    },
  });
  // eslint-disable-next-line no-console
  console.log('[camera-capture] registered every 10min KST 06:00-23:50 (per-class schedule)');
}
```
> 참고: `cron-registry.ts`의 `fn` 타입은 `() => Promise<unknown> | unknown`이고 `executeCron`이 `await fn()`하므로 위 async `fn`은 그대로 동작한다(확인됨).

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/api test camera-capture-trigger`
Expected: PASS.

- [ ] **Step 5: 커밋**

```bash
git add apps/api/src/scheduler/camera-capture-trigger.ts apps/api/src/scheduler/camera-capture-trigger.test.ts
git commit -m "feat(api): 캡쳐 크론 창 확대·클래스별 스케줄 평가"
```

---

## Task 8: 클라이언트 activeClassIds 게이트

**Files:**
- Modify: `apps/web/src/features/camera/hooks/useCameraCapture.ts:142-147`

- [ ] **Step 1: 핸들러 시그니처·게이트 수정**

`useCameraCapture.ts`의 `s.on('camera:capture-request', ...)` 콜백(142행)을 아래로 교체(앞부분만):
```ts
    s.on('camera:capture-request', async (payload: { jobId: string; timestamp: string; activeClassIds?: string[] }) => {
      const classId = readClassIdCookie();
      if (!classId) return; // 클래스 미진입 → 모니터링 대상 아님

      // 서버가 스케줄·공휴일을 평가해 활성 클래스만 보낸다. 내 클래스가 빠졌으면 생략.
      // (구버전 payload엔 activeClassIds 없음 → 기존 동작 유지)
      if (Array.isArray(payload.activeClassIds) && !payload.activeClassIds.includes(classId)) return;

      // 클래스가 카메라 캡쳐를 비활성화했으면 캡쳐·난입 모달 모두 생략.
      if (!useCameraStore.getState().monitoringEnabled) return;
```
(이후 `const stream = ...` 부분은 그대로.)

- [ ] **Step 2: 타입체크·린트 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 에러 없음.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/camera/hooks/useCameraCapture.ts
git commit -m "feat: 클라 캡쳐 핸들러에 activeClassIds 게이트 추가"
```

---

## Task 9: 설정 UI — 스케줄·공휴일 섹션

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/CameraCaptureScheduleSection.tsx`
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx`

- [ ] **Step 1: 섹션 컴포넌트 작성**

`CameraCaptureScheduleSection.tsx`:
```tsx
'use client';

import type { CaptureScheduleRule } from '@campfire/shared';

const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];
export const STARTER_RULE: CaptureScheduleRule = { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' };

interface Props {
  enabled: boolean;
  onEnabledChange: (v: boolean) => void;
  schedule: CaptureScheduleRule[];
  onScheduleChange: (v: CaptureScheduleRule[]) => void;
  excludeHolidays: boolean;
  onExcludeHolidaysChange: (v: boolean) => void;
  manualHolidays: string[];
  onManualHolidaysChange: (v: string[]) => void;
}

export function CameraCaptureScheduleSection({
  enabled, onEnabledChange, schedule, onScheduleChange,
  excludeHolidays, onExcludeHolidaysChange, manualHolidays, onManualHolidaysChange,
}: Props) {
  function toggleEnabled(checked: boolean) {
    onEnabledChange(checked);
    // 켤 때 스케줄이 비어 있으면 시작 예시 1개 자동 추가
    if (checked && schedule.length === 0) onScheduleChange([{ ...STARTER_RULE }]);
  }
  function updateRule(i: number, patch: Partial<CaptureScheduleRule>) {
    onScheduleChange(schedule.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }
  function toggleDay(i: number, day: number) {
    const r = schedule[i]!;
    const days = r.days.includes(day) ? r.days.filter((d) => d !== day) : [...r.days, day].sort((a, b) => a - b);
    updateRule(i, { days });
  }

  return (
    <div>
      <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">카메라 자동 캡쳐</label>
      <label className="flex cursor-pointer items-center gap-3 rounded-lg bg-[#2c2e35] p-3">
        <input type="checkbox" checked={enabled} onChange={(e) => toggleEnabled(e.target.checked)} className="h-4 w-4 accent-orange-500" />
        <span className="text-sm text-zinc-200">이 클래스에서 카메라 자동 시작·출석 캡쳐 사용</span>
      </label>

      {enabled && (
        <div className="mt-3 space-y-3 rounded-lg bg-[#2c2e35] p-3">
          <p className="text-[11px] text-zinc-500">규칙이 없으면 캡쳐하지 않습니다. 각 규칙의 요일·시간대에만 캡쳐합니다.</p>

          {schedule.map((rule, i) => (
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
                <button type="button" onClick={() => onScheduleChange(schedule.filter((_, idx) => idx !== i))}
                  className="ml-auto rounded px-2 py-1 text-xs text-zinc-400 hover:text-red-300">삭제</button>
              </div>
            </div>
          ))}

          <button type="button" onClick={() => onScheduleChange([...schedule, { ...STARTER_RULE }])}
            className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600">+ 시간대 추가</button>

          <label className="flex cursor-pointer items-center gap-2 border-t border-zinc-700/50 pt-3">
            <input type="checkbox" checked={excludeHolidays} onChange={(e) => onExcludeHolidaysChange(e.target.checked)} className="h-4 w-4 accent-orange-500" />
            <span className="text-sm text-zinc-200">공휴일 제외(한국 공휴일 자동)</span>
          </label>

          {excludeHolidays && (
            <div className="space-y-1.5">
              <p className="text-[11px] text-zinc-500">추가로 제외할 날짜(개강일·휴강일 등)</p>
              {manualHolidays.map((d, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input type="date" value={d}
                    onChange={(e) => onManualHolidaysChange(manualHolidays.map((x, idx) => (idx === i ? e.target.value : x)))}
                    className="rounded bg-zinc-800 px-2 py-1 text-sm text-white" />
                  <button type="button" onClick={() => onManualHolidaysChange(manualHolidays.filter((_, idx) => idx !== i))}
                    className="rounded px-2 py-1 text-xs text-zinc-400 hover:text-red-300">삭제</button>
                </div>
              ))}
              <button type="button" onClick={() => onManualHolidaysChange([...manualHolidays, ''])}
                className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600">+ 제외일 추가</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: GeneralTab 연결**

`GeneralTab.tsx` 수정:
- import 추가: `import { CameraCaptureScheduleSection } from './CameraCaptureScheduleSection';` 및 `import type { CaptureScheduleRule } from '@campfire/shared';`
- 상태 추가(16행 cameraCaptureEnabled 아래):
```ts
  const [cameraCaptureSchedule, setCameraCaptureSchedule] = useState<CaptureScheduleRule[]>([]);
  const [cameraCaptureExcludeHolidays, setCameraCaptureExcludeHolidays] = useState(false);
  const [cameraCaptureManualHolidays, setCameraCaptureManualHolidays] = useState<string[]>([]);
```
- 로드 effect(20-27행)에 추가:
```ts
    setCameraCaptureSchedule(data.cameraCaptureSchedule ?? []);
    setCameraCaptureExcludeHolidays(data.cameraCaptureExcludeHolidays ?? false);
    setCameraCaptureManualHolidays(data.cameraCaptureManualHolidays ?? []);
```
- `update({...})` 호출(41-50행)에 추가(빈 문자열 제외일은 저장 전 정리):
```ts
        cameraCaptureSchedule,
        cameraCaptureExcludeHolidays,
        cameraCaptureManualHolidays: cameraCaptureManualHolidays.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
```
- 기존 "카메라 자동 캡쳐" `<div>`(167-181행) 전체를 아래로 교체:
```tsx
      <CameraCaptureScheduleSection
        enabled={cameraCaptureEnabled}
        onEnabledChange={setCameraCaptureEnabled}
        schedule={cameraCaptureSchedule}
        onScheduleChange={setCameraCaptureSchedule}
        excludeHolidays={cameraCaptureExcludeHolidays}
        onExcludeHolidaysChange={setCameraCaptureExcludeHolidays}
        manualHolidays={cameraCaptureManualHolidays}
        onManualHolidaysChange={setCameraCaptureManualHolidays}
      />
```

- [ ] **Step 3: 타입체크·린트 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 에러 없음.

- [ ] **Step 4: 커밋**

```bash
git add "apps/web/src/components/ui/ClassSettingsModal/tabs/CameraCaptureScheduleSection.tsx" "apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx"
git commit -m "feat: 설정 UI에 캡쳐 스케줄·공휴일 섹션 추가"
```

---

## Task 10: 전체 검증

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify` (lint + typecheck + test 일괄)
Expected: exit 0. 카메라 관련 기존 테스트 회귀 없음.

- [ ] **Step 2: 빌드 확인**

Run: `pnpm build`
Expected: 성공.

- [ ] **Step 3: 최종 커밋(필요 시)**

남은 변경 없으면 생략.

---

## 배포 메모 (구현 후, 오너 승인 필요)

- 마이그레이션 `camera_capture_schedule`는 deploy [6/9]에서 적용. **적용 즉시 모든 기존 클래스 캡쳐가 OFF**가 되므로, 배포 후 운영팀이 클래스별 스케줄을 다시 켜야 캡쳐 재개됨을 공지.
- `apps/api` 크론 변경은 api 컨테이너 재배포로 반영.
- 배포 후 운영 스모크: 한 클래스에 현재 시각 포함 규칙 저장 → 다음 10분 틱에 캡쳐 들어오는지, 창 밖 클래스는 안 들어오는지, 업로드 403 동작 확인.
