# Activity Report Phase 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 클래스 설정 모달 새 탭 "활동 리포트"에서 7일/30일/90일/사용자 정의 기간의 멤버별 5개 메트릭 (활동시간/메시지/비디오/채널 dwell/출석) on-demand 집계 + CSV export.

**Architecture:** 신규 DB 마이그레이션 없음. 기존 5개 테이블 (activity_sessions, channel_dwell_sessions, messages, audit_logs, attendance) 직접 raw SQL로 5개 메트릭 병렬 집계. UI는 ClassSettingsModal 새 탭 + 기간 선택 + 정렬 가능한 그리드 + 클라이언트 측 CSV 변환.

**Tech Stack:** Next.js 15 App Router, Prisma 6 (`$queryRaw` for window functions), TypeScript strict, vitest, Tailwind, lucide-react.

**Spec reference:** `docs/superpowers/specs/2026-05-12-activity-report-phase3-design.md`

---

## File Structure

### 신규 파일

```
apps/web/src/app/api/v1/classes/[classId]/activity/report/
└─ route.ts                                                  # GET — 5개 메트릭 병렬 집계

apps/web/src/components/ui/ClassSettingsModal/tabs/
├─ ClassActivityReportTab.tsx                                # 메인 탭 (state + 데이터 fetch)
└─ ClassActivityReportTab/
   ├─ RangeSelector.tsx                                      # 7d/30d/90d preset + custom date picker
   ├─ ReportTable.tsx                                        # 멤버 × 5 메트릭 그리드 + 정렬
   ├─ _lib.ts                                                # CSV 변환 + 기간 + 포맷 helpers
   └─ _lib.test.ts
```

### 수정 파일

```
packages/shared/src/contracts/index.ts                       # ActivityReportMemberDto, ActivityReportResponseDto
apps/web/src/components/ui/ClassSettingsModal/_lib.ts        # TAB_IDS + TAB_LABELS (9탭)
apps/web/src/components/ui/ClassSettingsModal.tsx            # 'report' 탭 wire
```

---

## Task 순서

| # | Task | 의존성 |
|---|---|---|
| 1 | Shared contracts (ActivityReportMemberDto, ActivityReportResponseDto) | — |
| 2 | `_lib.ts` (CSV 변환, 기간 helpers, 메트릭 포맷) + 테스트 | 1 |
| 3 | GET /api/v1/classes/[id]/activity/report endpoint | 1 |
| 4 | RangeSelector 컴포넌트 (preset + date picker) | 1, 2 |
| 5 | ReportTable 컴포넌트 (멤버 그리드 + 정렬) | 1, 2 |
| 6 | ClassActivityReportTab 메인 컨테이너 (state + fetch + CSV) | 3, 4, 5 |
| 7 | ClassSettingsModal TAB_IDS + wire | 6 |
| 8 | 전체 verify + 운영 검증 | 1~7 |

---

## Task 1: Shared contracts

**Files:**
- Modify: `packages/shared/src/contracts/index.ts`

- [ ] **Step 1: 타입 추가**

`packages/shared/src/contracts/index.ts` 파일 끝 (Phase 2 contracts 다음)에 추가:

```ts
// ── Activity report (Phase 3) ────────────────────────────
// spec: 2026-05-12-activity-report-phase3-design.md

export interface ActivityReportTopChannel {
  channelId: string;
  channelName: string;
  dwellMs: number;
}

export interface ActivityReportMemberDto {
  userId: string;
  name: string;
  avatarUrl: string | null;
  role: 'INSTRUCTOR' | 'ASSISTANT' | 'MANAGER' | 'MENTOR' | 'STUDENT';
  /** 기간 내 누적 활동 시간 (ms). open 세션은 NOW까지로 보간. */
  activityMs: number;
  /** 기간 내 작성 메시지 수 (soft-deleted 제외). */
  messageCount: number;
  /** 기간 내 비디오 세션 시간 (ms). VIDEO_JOIN ↔ VIDEO_LEAVE 페어 SUM. */
  videoMs: number;
  /** 기간 내 dwell 시간 내림차순 top 3 채널. dwellMs는 닫힌 세션만 집계. */
  topChannels: ActivityReportTopChannel[];
  /** 기간 내 출석한 일 수 (DISTINCT date of attendance.joined_at, KST). */
  attendedDays: number;
}

export interface ActivityReportResponseDto {
  data: {
    range: {
      start: string;        // YYYY-MM-DD, KST 기준 시작일 (inclusive)
      end: string;          // YYYY-MM-DD, KST 기준 종료일 (exclusive)
      totalDays: number;    // end - start
    };
    members: ActivityReportMemberDto[];
  };
}
```

- [ ] **Step 2: typecheck**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/shared typecheck
```
Expected: 0 errors.

- [ ] **Step 3: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add packages/shared/src/contracts/index.ts
git commit -m "feat(shared): add ActivityReportMemberDto + ActivityReportResponseDto"
```

---

## Task 2: `_lib.ts` (helpers) + 테스트

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.ts`
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.test.ts`

- [ ] **Step 1: 테스트 파일 작성 (TDD red)**

```ts
import { describe, it, expect } from 'vitest';
import {
  presetToRange,
  formatMinutes,
  computeAttendanceRate,
  toCsv,
  sanitizeFilename,
  type Preset,
} from './_lib';
import type { ActivityReportResponseDto } from '@campfire/shared';

describe('presetToRange', () => {
  it('7d → 7일 전부터 내일까지 (오늘 포함)', () => {
    const now = new Date('2026-05-12T15:00:00+09:00'); // KST
    const r = presetToRange('7d', now);
    expect(r.start).toBe('2026-05-06');
    expect(r.end).toBe('2026-05-13'); // exclusive
  });
  it('30d → 30일 전부터 내일까지', () => {
    const now = new Date('2026-05-12T15:00:00+09:00');
    const r = presetToRange('30d', now);
    expect(r.start).toBe('2026-04-13');
    expect(r.end).toBe('2026-05-13');
  });
  it('90d → 90일 전부터 내일까지', () => {
    const now = new Date('2026-05-12T15:00:00+09:00');
    const r = presetToRange('90d', now);
    expect(r.start).toBe('2026-02-12');
    expect(r.end).toBe('2026-05-13');
  });
});

describe('formatMinutes', () => {
  it('0ms → "0m"', () => {
    expect(formatMinutes(0)).toBe('0m');
  });
  it('59초 → "0m"', () => {
    expect(formatMinutes(59_000)).toBe('0m');
  });
  it('1분 → "1m"', () => {
    expect(formatMinutes(60_000)).toBe('1m');
  });
  it('1시간 → "1h 0m"', () => {
    expect(formatMinutes(60 * 60_000)).toBe('1h 0m');
  });
  it('5시간 22분 → "5h 22m"', () => {
    expect(formatMinutes((5 * 60 + 22) * 60_000)).toBe('5h 22m');
  });
});

describe('computeAttendanceRate', () => {
  it('출석 7일 / 전체 7일 → 100%', () => {
    expect(computeAttendanceRate(7, 7)).toBe('100%');
  });
  it('출석 3일 / 전체 7일 → 43%', () => {
    expect(computeAttendanceRate(3, 7)).toBe('43%');
  });
  it('전체 0일 → "-"', () => {
    expect(computeAttendanceRate(0, 0)).toBe('-');
  });
});

describe('sanitizeFilename', () => {
  it('일반 클래스명 통과', () => {
    expect(sanitizeFilename('backend-5')).toBe('backend-5');
  });
  it('한글 통과', () => {
    expect(sanitizeFilename('백엔드 5기')).toBe('백엔드 5기');
  });
  it('file system 위험 문자 underscore 치환', () => {
    expect(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
  });
});

describe('toCsv', () => {
  const baseReport: ActivityReportResponseDto = {
    data: {
      range: { start: '2026-05-06', end: '2026-05-13', totalDays: 7 },
      members: [
        {
          userId: 'u1',
          name: '김강사',
          avatarUrl: null,
          role: 'INSTRUCTOR',
          activityMs: (5 * 60 + 22) * 60_000,
          messageCount: 34,
          videoMs: (2 * 60 + 15) * 60_000,
          topChannels: [
            { channelId: 'c1', channelName: '공지', dwellMs: 60 * 60_000 },
            { channelId: 'c2', channelName: '일반', dwellMs: 30 * 60_000 },
          ],
          attendedDays: 7,
        },
      ],
    },
  };

  it('BOM 포함', () => {
    const { content } = toCsv(baseReport, '백엔드 5기');
    expect(content.charCodeAt(0)).toBe(0xfeff);
  });

  it('헤더 13개 컬럼', () => {
    const { content } = toCsv(baseReport, '백엔드 5기');
    const lines = content.split('\n');
    const headers = lines[0]!.replace(/^﻿/, '').split(',');
    expect(headers).toHaveLength(13);
    expect(headers[0]).toBe('"이름"');
  });

  it('데이터 행 escape + 분 단위 변환', () => {
    const { content } = toCsv(baseReport, '백엔드 5기');
    const dataRow = content.split('\n')[1]!;
    expect(dataRow).toContain('"김강사"');
    expect(dataRow).toContain('"INSTRUCTOR"');
    expect(dataRow).toContain('"322"'); // 5h22m = 322m
    expect(dataRow).toContain('"34"');   // messageCount
    expect(dataRow).toContain('"135"');  // 2h15m = 135m
    expect(dataRow).toContain('"공지"');
    expect(dataRow).toContain('"60"');   // 60m
    expect(dataRow).toContain('"일반"');
    expect(dataRow).toContain('"30"');
  });

  it('top channel 부족 시 빈 값', () => {
    const { content } = toCsv(baseReport, 'cls');
    const dataRow = content.split('\n')[1]!;
    // 2개 채널만 있으니 channel3 + time3은 빈 문자열
    const fields = dataRow.split('","');
    expect(fields[fields.length - 3]!.replace(/"$/, '')).toBe(''); // channel3 name
  });

  it('파일명 sanitize + 기간 포함', () => {
    const { filename } = toCsv(baseReport, 'cls/with*slash');
    expect(filename).toBe('cls_with_slash-activity-report-2026-05-06-2026-05-13.csv');
  });

  it('쌍따옴표 escape', () => {
    const reportWithQuote: ActivityReportResponseDto = {
      ...baseReport,
      data: {
        ...baseReport.data,
        members: [{ ...baseReport.data.members[0]!, name: '김 "강사"' }],
      },
    };
    const { content } = toCsv(reportWithQuote, 'cls');
    expect(content).toContain('"김 ""강사"""');
  });
});
```

- [ ] **Step 2: 테스트 실행 (실패 확인)**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web test -- _lib.test
```
Expected: FAIL — module not found.

- [ ] **Step 3: 구현 작성**

`apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.ts`:

```ts
import type { ActivityReportResponseDto } from '@campfire/shared';

export type Preset = '7d' | '30d' | '90d' | 'custom';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** Date 객체를 KST 기준 YYYY-MM-DD 문자열로 변환 (UTC + 9h). */
function toKstDateString(d: Date): string {
  const kst = new Date(d.getTime() + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** preset → { start, end } (KST YYYY-MM-DD). end는 exclusive (내일). */
export function presetToRange(preset: Exclude<Preset, 'custom'>, now: Date = new Date()): { start: string; end: string } {
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  const ms = days * 24 * 60 * 60 * 1000;
  const oneDayMs = 24 * 60 * 60 * 1000;
  const end = new Date(now.getTime() + oneDayMs); // 내일
  const start = new Date(end.getTime() - (days + 1) * oneDayMs);
  // start: now - days 일 (오늘 포함 시작)
  // end: 내일 (오늘 포함 종료)
  // KST 자정 정렬
  return {
    start: toKstDateString(new Date(start.getTime() + oneDayMs)),
    end: toKstDateString(end),
  };
}

/** ms → "Xh Ym" 또는 "Ym". 1분 미만 "0m". */
export function formatMinutes(ms: number): string {
  if (ms < 60_000) return '0m';
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

/** 출석률 "N%" 또는 totalDays=0이면 "-". */
export function computeAttendanceRate(attendedDays: number, totalDays: number): string {
  if (totalDays === 0) return '-';
  return `${Math.round((attendedDays / totalDays) * 100)}%`;
}

/** 파일 시스템 위험 문자 underscore 치환 ( / \ : * ? " < > | ). */
export function sanitizeFilename(name: string): string {
  return name.replace(/[/\\:*?"<>|]/g, '_');
}

/**
 * 리포트 → CSV (BOM 포함, Excel 한글 호환).
 * 컬럼 13개: 이름, 역할, 활동시간(분), 메시지수, 비디오시간(분), 채널1, 채널1시간(분), 채널2, 채널2시간(분), 채널3, 채널3시간(분), 출석일수, 전체일수.
 */
export function toCsv(report: ActivityReportResponseDto, className: string): { content: string; filename: string } {
  const headers = [
    '이름', '역할', '활동시간(분)', '메시지수', '비디오시간(분)',
    '채널1', '채널1시간(분)', '채널2', '채널2시간(분)', '채널3', '채널3시간(분)',
    '출석일수', '전체일수',
  ];

  const rows = report.data.members.map((m) => {
    const tc = m.topChannels;
    return [
      m.name,
      m.role,
      String(Math.round(m.activityMs / 60_000)),
      String(m.messageCount),
      String(Math.round(m.videoMs / 60_000)),
      tc[0]?.channelName ?? '',
      tc[0] ? String(Math.round(tc[0].dwellMs / 60_000)) : '',
      tc[1]?.channelName ?? '',
      tc[1] ? String(Math.round(tc[1].dwellMs / 60_000)) : '',
      tc[2]?.channelName ?? '',
      tc[2] ? String(Math.round(tc[2].dwellMs / 60_000)) : '',
      String(m.attendedDays),
      String(report.data.range.totalDays),
    ];
  });

  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [headers, ...rows].map((r) => r.map(escape).join(','));
  const content = '﻿' + lines.join('\n');
  const filename = `${sanitizeFilename(className)}-activity-report-${report.data.range.start}-${report.data.range.end}.csv`;

  return { content, filename };
}
```

- [ ] **Step 4: 테스트 재실행**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web test -- _lib.test
```
Expected: PASS. 모든 테스트 통과.

만약 `presetToRange` 테스트가 timezone 차이로 실패하면 KST 기준 자정 계산 로직 검토. 위 구현은 `toKstDateString`이 UTC + 9h offset 적용 후 date 추출 — KST에서 same-day 계산.

- [ ] **Step 5: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.ts apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.test.ts
git commit -m "feat(web): activity report _lib — CSV + range + format helpers"
```

---

## Task 3: GET /api/v1/classes/[id]/activity/report endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts`

- [ ] **Step 1: route 파일 작성**

```ts
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 370;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** YYYY-MM-DD (KST) → UTC Date (KST 00:00 시점). */
function kstDateToUtc(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return null;
  const [_, y, m, d] = match;
  const utc = Date.UTC(Number(y), Number(m) - 1, Number(d));
  return new Date(utc - KST_OFFSET_MS);
}

export const GET = withErrorHandler(async (req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';

  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  const url = new URL(req.url);
  const startParam = url.searchParams.get('start');
  const endParam = url.searchParams.get('end');

  // default: 지난 7일 (preset 7d)
  const nowUtc = new Date();
  const defaultEnd = new Date(nowUtc.getTime() + ONE_DAY_MS);  // 내일 KST 00:00 base
  const defaultStart = new Date(defaultEnd.getTime() - 7 * ONE_DAY_MS);

  const startUtc = startParam ? kstDateToUtc(startParam) : defaultStart;
  const endUtc = endParam ? kstDateToUtc(endParam) : defaultEnd;

  if (!startUtc || !endUtc) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'start/end는 YYYY-MM-DD 형식' } }, { status: 400 });
  }

  if (startUtc.getTime() >= endUtc.getTime()) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'start는 end보다 이전이어야 함' } }, { status: 400 });
  }

  const totalDays = Math.round((endUtc.getTime() - startUtc.getTime()) / ONE_DAY_MS);
  if (totalDays > MAX_RANGE_DAYS) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `최대 ${MAX_RANGE_DAYS}일까지 조회 가능` } }, { status: 400 });
  }

  // 미래 종료 차단 (오늘 + 1일까지 OK)
  if (endUtc.getTime() > nowUtc.getTime() + 2 * ONE_DAY_MS) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'end는 미래일 수 없음' } }, { status: 400 });
  }

  // 클래스의 모든 enrollment + user info (baseline)
  const enrollments = await prisma.enrollment.findMany({
    where: { classId },
    include: {
      user: { select: { id: true, name: true, avatarUrl: true } },
    },
  });

  const memberMap = new Map<string, { name: string; avatarUrl: string | null; role: typeof enrollments[number]['role'] }>();
  for (const e of enrollments) {
    memberMap.set(e.user.id, { name: e.user.name, avatarUrl: e.user.avatarUrl, role: e.role });
  }
  const userIds = enrollments.map((e) => e.user.id);

  if (userIds.length === 0) {
    return NextResponse.json({
      data: {
        range: { start: toKstDateString(startUtc), end: toKstDateString(endUtc), totalDays },
        members: [],
      },
    });
  }

  // === 5개 메트릭 병렬 집계 ===
  const [activityRows, messageRows, videoRows, channelRows, attendanceRows, channelNames] = await Promise.all([
    // 1. activity_sessions: open session NOW 보간
    prisma.$queryRaw<Array<{ user_id: string; active_ms: bigint }>>(Prisma.sql`
      SELECT user_id, SUM(
        CASE WHEN ended_at IS NULL
          THEN (EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000)::bigint
          ELSE duration_ms::bigint
        END
      )::bigint AS active_ms
      FROM activity_sessions
      WHERE class_id = ${classId}
        AND started_at >= ${startUtc}
        AND started_at < ${endUtc}
        AND user_id = ANY(${userIds}::text[])
      GROUP BY user_id
    `),

    // 2. messages: COUNT(*) WHERE channel.class_id, soft delete 제외
    prisma.$queryRaw<Array<{ user_id: string; message_count: bigint }>>(Prisma.sql`
      SELECT m.user_id, COUNT(*)::bigint AS message_count
      FROM messages m
      JOIN channels c ON c.id = m.channel_id
      WHERE c.class_id = ${classId}
        AND m.user_id = ANY(${userIds}::text[])
        AND m.created_at >= ${startUtc}
        AND m.created_at < ${endUtc}
        AND m.deleted_at IS NULL
      GROUP BY m.user_id
    `),

    // 3. audit_logs VIDEO_JOIN ↔ VIDEO_LEAVE 페어
    prisma.$queryRaw<Array<{ user_id: string; video_ms: bigint }>>(Prisma.sql`
      WITH events AS (
        SELECT user_id, action, created_at,
               LAG(action) OVER (PARTITION BY user_id ORDER BY created_at) AS prev_action,
               LAG(created_at) OVER (PARTITION BY user_id ORDER BY created_at) AS prev_at
        FROM audit_logs
        WHERE target = ${'class-' + classId}
          AND action IN ('VIDEO_JOIN', 'VIDEO_LEAVE')
          AND user_id IS NOT NULL
          AND user_id = ANY(${userIds}::text[])
          AND created_at >= ${startUtc}
          AND created_at < ${endUtc}
      )
      SELECT user_id, SUM((EXTRACT(EPOCH FROM (created_at - prev_at)) * 1000)::bigint)::bigint AS video_ms
      FROM events
      WHERE action = 'VIDEO_LEAVE' AND prev_action = 'VIDEO_JOIN'
      GROUP BY user_id
    `),

    // 4. channel_dwell_sessions top 3 per user (ROW_NUMBER)
    prisma.$queryRaw<Array<{ user_id: string; channel_id: string; dwell_ms: bigint }>>(Prisma.sql`
      WITH per_user_channel AS (
        SELECT user_id, channel_id, SUM(duration_ms)::bigint AS dwell_ms
        FROM channel_dwell_sessions
        WHERE class_id = ${classId}
          AND user_id = ANY(${userIds}::text[])
          AND started_at >= ${startUtc}
          AND started_at < ${endUtc}
          AND ended_at IS NOT NULL
        GROUP BY user_id, channel_id
      ),
      ranked AS (
        SELECT user_id, channel_id, dwell_ms,
               ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY dwell_ms DESC) AS rn
        FROM per_user_channel
      )
      SELECT user_id, channel_id, dwell_ms
      FROM ranked
      WHERE rn <= 3
    `),

    // 5. attendance: COUNT(DISTINCT date)
    prisma.$queryRaw<Array<{ user_id: string; attended_days: bigint }>>(Prisma.sql`
      SELECT user_id, COUNT(DISTINCT DATE(joined_at AT TIME ZONE 'Asia/Seoul'))::bigint AS attended_days
      FROM attendance
      WHERE class_id = ${classId}
        AND user_id = ANY(${userIds}::text[])
        AND joined_at >= ${startUtc}
        AND joined_at < ${endUtc}
      GROUP BY user_id
    `),

    // 6. 채널 이름 조회 (top 3에 등장하는 채널들만)
    prisma.channel.findMany({
      where: { classId },
      select: { id: true, name: true },
    }),
  ]);

  // === merge ===
  const activityMap = new Map(activityRows.map((r) => [r.user_id, Number(r.active_ms)]));
  const messageMap = new Map(messageRows.map((r) => [r.user_id, Number(r.message_count)]));
  const videoMap = new Map(videoRows.map((r) => [r.user_id, Number(r.video_ms)]));
  const attendanceMap = new Map(attendanceRows.map((r) => [r.user_id, Number(r.attended_days)]));
  const channelNameMap = new Map(channelNames.map((c) => [c.id, c.name]));

  // top channels: userId → list (ROW_NUMBER order)
  const topChannelMap = new Map<string, { channelId: string; channelName: string; dwellMs: number }[]>();
  for (const r of channelRows) {
    const list = topChannelMap.get(r.user_id) ?? [];
    list.push({
      channelId: r.channel_id,
      channelName: channelNameMap.get(r.channel_id) ?? '(삭제됨)',
      dwellMs: Number(r.dwell_ms),
    });
    topChannelMap.set(r.user_id, list);
  }

  // role priority 정렬
  const ROLE_PRIORITY: Record<string, number> = {
    INSTRUCTOR: 0, ASSISTANT: 1, MANAGER: 2, MENTOR: 3, STUDENT: 4,
  };

  const members = userIds.map((uid) => {
    const m = memberMap.get(uid)!;
    return {
      userId: uid,
      name: m.name,
      avatarUrl: m.avatarUrl,
      role: m.role,
      activityMs: activityMap.get(uid) ?? 0,
      messageCount: messageMap.get(uid) ?? 0,
      videoMs: videoMap.get(uid) ?? 0,
      topChannels: topChannelMap.get(uid) ?? [],
      attendedDays: attendanceMap.get(uid) ?? 0,
    };
  });

  members.sort((a, b) => {
    const pa = ROLE_PRIORITY[a.role] ?? 99;
    const pb = ROLE_PRIORITY[b.role] ?? 99;
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name, 'ko');
  });

  return NextResponse.json({
    data: {
      range: { start: toKstDateString(startUtc), end: toKstDateString(endUtc), totalDays },
      members,
    },
  });
});

function toKstDateString(d: Date): string {
  const kst = new Date(d.getTime() + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
```

- [ ] **Step 2: typecheck + lint**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 0 errors. 기존 livekit warnings 무시 OK.

만약 `Prisma.sql` import 안 됨: prisma client에서 named export 확인. 일반적으로 `import { Prisma } from '@prisma/client'`. 만약 다른 경로면 `apps/web/src/lib/prisma.ts`의 import 패턴 참고.

- [ ] **Step 3: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add 'apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts'
git commit -m "feat(web): add class activity report endpoint"
```

(commitlint subject-case는 lowercase 메시지로 안전)

---

## Task 4: RangeSelector 컴포넌트

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/RangeSelector.tsx`

- [ ] **Step 1: 컴포넌트 작성**

```tsx
'use client';

import { useState, useEffect } from 'react';
import { presetToRange, type Preset } from './_lib';

interface RangeSelectorProps {
  /** 현재 선택된 preset */
  preset: Preset;
  /** 사용자 정의 시작일 (YYYY-MM-DD, KST) */
  customStart: string;
  /** 사용자 정의 종료일 (YYYY-MM-DD, KST, exclusive) */
  customEnd: string;
  /** 변경 시 부모로 통지 — preset 그대로 또는 custom 입력 */
  onChange: (next: { preset: Preset; customStart: string; customEnd: string }) => void;
}

const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: '7d', label: '지난 7일' },
  { value: '30d', label: '지난 30일' },
  { value: '90d', label: '지난 90일' },
  { value: 'custom', label: '사용자 정의' },
];

export function RangeSelector({ preset, customStart, customEnd, onChange }: RangeSelectorProps) {
  // 종료일 max = 오늘 (KST). 시작일 < 종료일.
  const [todayKst, setTodayKst] = useState<string>('');
  useEffect(() => {
    const now = new Date();
    const kstNow = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    const y = kstNow.getUTCFullYear();
    const m = String(kstNow.getUTCMonth() + 1).padStart(2, '0');
    const d = String(kstNow.getUTCDate()).padStart(2, '0');
    setTodayKst(`${y}-${m}-${d}`);
  }, []);

  function handlePresetClick(p: Preset) {
    if (p === 'custom') {
      // 처음 custom 선택: 기본 7d 범위로 시작
      if (preset !== 'custom') {
        const r = presetToRange('7d');
        onChange({ preset: 'custom', customStart: r.start, customEnd: r.end });
      } else {
        onChange({ preset: 'custom', customStart, customEnd });
      }
    } else {
      onChange({ preset: p, customStart, customEnd });
    }
  }

  function handleStartChange(v: string) {
    if (v && customEnd && v >= customEnd) return; // start < end 검증
    onChange({ preset: 'custom', customStart: v, customEnd });
  }

  function handleEndChange(v: string) {
    if (v && customStart && customStart >= v) return;
    onChange({ preset: 'custom', customStart, customEnd: v });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => handlePresetClick(p.value)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              preset === p.value
                ? 'bg-orange-600 text-white'
                : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {preset === 'custom' && (
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <input
            type="date"
            value={customStart}
            max={todayKst}
            onChange={(e) => handleStartChange(e.target.value)}
            className="rounded border border-zinc-600 bg-zinc-800 px-2 py-1 text-white"
          />
          <span>~</span>
          <input
            type="date"
            value={customEnd}
            max={todayKst}
            onChange={(e) => handleEndChange(e.target.value)}
            className="rounded border border-zinc-600 bg-zinc-800 px-2 py-1 text-white"
          />
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: typecheck + lint**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 0 errors.

- [ ] **Step 3: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/RangeSelector.tsx
git commit -m "feat(web): activity report range selector — preset + custom date picker"
```

---

## Task 5: ReportTable 컴포넌트

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/ReportTable.tsx`

- [ ] **Step 1: 컴포넌트 작성**

```tsx
'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ActivityReportMemberDto } from '@campfire/shared';
import { Avatar } from '@/components/ui/Avatar';
import { formatMinutes, computeAttendanceRate } from './_lib';

type SortKey = 'role' | 'activity' | 'message' | 'video' | 'attendance';
type SortDir = 'asc' | 'desc';

const ROLE_LABEL: Record<ActivityReportMemberDto['role'], string> = {
  INSTRUCTOR: '강사',
  ASSISTANT: '보조강사',
  MANAGER: '매니저',
  MENTOR: '멘토',
  STUDENT: '학생',
};

const ROLE_PRIORITY: Record<ActivityReportMemberDto['role'], number> = {
  INSTRUCTOR: 0, ASSISTANT: 1, MANAGER: 2, MENTOR: 3, STUDENT: 4,
};

interface Props {
  members: ActivityReportMemberDto[];
  totalDays: number;
}

export function ReportTable({ members, totalDays }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('role');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const sortedMembers = useMemo(() => {
    const arr = [...members];
    arr.sort((a, b) => {
      let diff = 0;
      if (sortKey === 'role') {
        diff = ROLE_PRIORITY[a.role] - ROLE_PRIORITY[b.role];
        if (diff === 0) diff = a.name.localeCompare(b.name, 'ko');
      } else if (sortKey === 'activity') {
        diff = a.activityMs - b.activityMs;
      } else if (sortKey === 'message') {
        diff = a.messageCount - b.messageCount;
      } else if (sortKey === 'video') {
        diff = a.videoMs - b.videoMs;
      } else if (sortKey === 'attendance') {
        diff = a.attendedDays - b.attendedDays;
      }
      return sortDir === 'asc' ? diff : -diff;
    });
    return arr;
  }, [members, sortKey, sortDir]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'role' ? 'asc' : 'desc');
    }
  }

  function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
    if (!active) return null;
    return dir === 'asc' ? <ChevronUp size={10} className="inline" /> : <ChevronDown size={10} className="inline" />;
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-[#202225]">
      <table className="w-full text-xs">
        <thead className="bg-[#2c2e35] text-zinc-400">
          <tr>
            <th className="px-2 py-2 text-left font-semibold cursor-pointer hover:text-white" onClick={() => handleSort('role')}>
              이름 <SortIcon active={sortKey === 'role'} dir={sortDir} />
            </th>
            <th className="px-2 py-2 text-right font-semibold cursor-pointer hover:text-white" onClick={() => handleSort('activity')}>
              활동 <SortIcon active={sortKey === 'activity'} dir={sortDir} />
            </th>
            <th className="px-2 py-2 text-right font-semibold cursor-pointer hover:text-white" onClick={() => handleSort('message')}>
              메시지 <SortIcon active={sortKey === 'message'} dir={sortDir} />
            </th>
            <th className="px-2 py-2 text-right font-semibold cursor-pointer hover:text-white" onClick={() => handleSort('video')}>
              비디오 <SortIcon active={sortKey === 'video'} dir={sortDir} />
            </th>
            <th className="px-2 py-2 text-left font-semibold">주요 채널</th>
            <th className="px-2 py-2 text-right font-semibold cursor-pointer hover:text-white" onClick={() => handleSort('attendance')}>
              출석 <SortIcon active={sortKey === 'attendance'} dir={sortDir} />
            </th>
          </tr>
        </thead>
        <tbody>
          {sortedMembers.map((m) => (
            <tr key={m.userId} className="border-t border-[#202225] hover:bg-[#2c2e35]/50">
              <td className="px-2 py-2">
                <div className="flex items-center gap-2">
                  <Avatar userId={m.userId} name={m.name} avatarUrl={m.avatarUrl} size="xs" />
                  <span className="truncate text-white">{m.name}</span>
                  <span className="rounded bg-zinc-700 px-1 py-0.5 text-[9px] text-zinc-400">{ROLE_LABEL[m.role]}</span>
                </div>
              </td>
              <td className="px-2 py-2 text-right text-zinc-300">{formatMinutes(m.activityMs)}</td>
              <td className="px-2 py-2 text-right text-zinc-300">{m.messageCount}</td>
              <td className="px-2 py-2 text-right text-zinc-300">{formatMinutes(m.videoMs)}</td>
              <td className="px-2 py-2 text-zinc-400">
                {m.topChannels.length === 0 ? (
                  <span className="text-zinc-600">-</span>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {m.topChannels.map((c) => (
                      <span key={c.channelId} className="rounded bg-zinc-700/50 px-1 text-[10px]">
                        #{c.channelName} {formatMinutes(c.dwellMs)}
                      </span>
                    ))}
                  </div>
                )}
              </td>
              <td className="px-2 py-2 text-right text-zinc-300">
                {m.attendedDays}/{totalDays}
                <span className="ml-1 text-[10px] text-zinc-500">({computeAttendanceRate(m.attendedDays, totalDays)})</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 2: typecheck + lint**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 0 errors. Avatar 컴포넌트의 `size="xs"`가 지원 안 되면 'sm'으로 fallback (체크 후 조정).

- [ ] **Step 3: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/ReportTable.tsx
git commit -m "feat(web): activity report table — sortable 5 metrics grid"
```

---

## Task 6: ClassActivityReportTab 메인 컨테이너

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab.tsx`

- [ ] **Step 1: 메인 컴포넌트 작성**

```tsx
'use client';

import { useState, useEffect, useCallback } from 'react';
import { Loader2, Download } from 'lucide-react';
import type { ActivityReportResponseDto } from '@campfire/shared';
import { RangeSelector } from './ClassActivityReportTab/RangeSelector';
import { ReportTable } from './ClassActivityReportTab/ReportTable';
import { presetToRange, toCsv, type Preset } from './ClassActivityReportTab/_lib';

interface Props {
  classId: string;
  className: string;
}

type ReportState = ActivityReportResponseDto | null | 'loading' | 'error';

export function ClassActivityReportTab({ classId, className }: Props) {
  const initial = presetToRange('7d');
  const [preset, setPreset] = useState<Preset>('7d');
  const [customStart, setCustomStart] = useState<string>(initial.start);
  const [customEnd, setCustomEnd] = useState<string>(initial.end);
  const [report, setReport] = useState<ReportState>(null);

  const fetchReport = useCallback(async () => {
    setReport('loading');
    const range = preset === 'custom'
      ? { start: customStart, end: customEnd }
      : presetToRange(preset);

    try {
      const res = await fetch(`/api/v1/classes/${classId}/activity/report?start=${range.start}&end=${range.end}`);
      if (!res.ok) {
        setReport('error');
        return;
      }
      const json = (await res.json()) as ActivityReportResponseDto;
      setReport(json);
    } catch {
      setReport('error');
    }
  }, [classId, preset, customStart, customEnd]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  function handleRangeChange(next: { preset: Preset; customStart: string; customEnd: string }) {
    setPreset(next.preset);
    setCustomStart(next.customStart);
    setCustomEnd(next.customEnd);
  }

  function handleDownloadCsv() {
    if (report === null || report === 'loading' || report === 'error') return;
    const { content, filename } = toCsv(report, className);
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const canDownload = report !== null && report !== 'loading' && report !== 'error';

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-white">활동 리포트</h3>
        <p className="mt-1 text-xs text-zinc-400">
          기간별 멤버 활동 통계. 메트릭: 활동 시간 / 메시지 / 비디오 / 채널 dwell / 출석.
        </p>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <RangeSelector
          preset={preset}
          customStart={customStart}
          customEnd={customEnd}
          onChange={handleRangeChange}
        />
        <button
          type="button"
          onClick={handleDownloadCsv}
          disabled={!canDownload}
          className="flex items-center gap-1.5 rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download size={12} /> CSV 다운로드
        </button>
      </div>

      {report === 'loading' && (
        <div className="flex items-center justify-center p-12 text-zinc-500">
          <Loader2 className="mr-2 animate-spin" size={16} /> 리포트 생성 중...
        </div>
      )}
      {report === 'error' && (
        <div className="p-4 text-sm text-red-400">리포트 로드 실패</div>
      )}
      {report !== null && report !== 'loading' && report !== 'error' && (
        <>
          <div className="text-xs text-zinc-500">
            {report.data.range.start} ~ {report.data.range.end} ({report.data.range.totalDays}일)
          </div>
          {report.data.members.length === 0 ? (
            <div className="p-4 text-sm text-zinc-400">수강생이 없습니다.</div>
          ) : (
            <ReportTable members={report.data.members} totalDays={report.data.range.totalDays} />
          )}
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: typecheck + lint**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 0 errors.

- [ ] **Step 3: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab.tsx
git commit -m "feat(web): class activity report tab — main container + CSV download"
```

---

## Task 7: TAB_IDS + wire

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/_lib.ts`
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx`

- [ ] **Step 1: TAB_IDS 확장**

`apps/web/src/components/ui/ClassSettingsModal/_lib.ts`의 `TAB_IDS` 줄을 다음으로 교체:

```ts
export const TAB_IDS = ['general', 'members', 'groups', 'announcements', 'daily-popup', 'auto-messages', 'activity', 'report', 'color'] as const;
```

TAB_LABELS에 'report' 추가 — activity와 color 사이:

```ts
export const TAB_LABELS: Record<TabId, string> = {
  general: '일반',
  members: '멤버',
  groups: '그룹',
  announcements: '공지 채널',
  'daily-popup': '데일리 팝업',
  'auto-messages': '자동 메시지',
  activity: '수강생 현황',
  report: '활동 리포트',
  color: '클래스 색상',
};
```

- [ ] **Step 2: ClassSettingsModal.tsx에 import + 렌더**

`apps/web/src/components/ui/ClassSettingsModal.tsx`에 import 추가:

```tsx
import { ClassActivityReportTab } from './ClassSettingsModal/tabs/ClassActivityReportTab';
```

`{tab === 'activity' && ...}` 다음, `{tab === 'color' && ...}` 직전에 추가:

```tsx
            {tab === 'report' && <ClassActivityReportTab classId={classId} className={className} />}
```

**중요:** `ClassActivityReportTab`이 `className` prop을 요구하지만 `ClassSettingsModal`은 현재 `className`을 받지 않음. 두 가지 옵션:
- (a) ClassSettingsModal이 className을 prop으로 받게 수정 + 호출부 모두 갱신 — scope-creep
- (b) ClassActivityReportTab 내부에서 GET /classes/{classId} (또는 enrollment + class.name)로 className 조회

**결정: (b)** — 컴포넌트 self-contained, 호출부 변경 없음. CSV download 시 className 사용.

ClassSettingsModal.tsx 변경은:
```tsx
            {tab === 'report' && <ClassActivityReportTab classId={classId} />}
```

`ClassActivityReportTab`의 Props에서 `className` 제거, 컴포넌트 내부에서 fetch:

```tsx
interface Props {
  classId: string;
}

export function ClassActivityReportTab({ classId }: Props) {
  // ...
  const [className, setClassName] = useState<string>('');

  useEffect(() => {
    fetch(`/api/v1/classes/${classId}`).then((r) => r.ok ? r.json() : null).then((json) => {
      if (json?.data?.name) setClassName(json.data.name);
    }).catch(() => {});
  }, [classId]);
  // ... 나머지는 동일, CSV download 시 className 사용 (빈 문자열이면 'class'로 fallback)
}
```

CSV download 시:
```ts
const name = className || classId;
const { content, filename } = toCsv(report, name);
```

→ Task 6의 ClassActivityReportTab.tsx 구현을 위처럼 수정. Task 7 step 2는 단순 import + wire만 추가.

이 수정 사항은 Task 6 구현 시 반영. Task 7은 다음 변경:

```tsx
import { ClassActivityReportTab } from './ClassSettingsModal/tabs/ClassActivityReportTab';
```
+
```tsx
            {tab === 'report' && <ClassActivityReportTab classId={classId} />}
```

- [ ] **Step 3: Task 6의 ClassActivityReportTab.tsx 수정 — className state + fetch**

Task 6에서 구현했던 컴포넌트의 Props 변경 + className state 추가:

```tsx
interface Props {
  classId: string;  // className prop 제거
}

export function ClassActivityReportTab({ classId }: Props) {
  const initial = presetToRange('7d');
  const [preset, setPreset] = useState<Preset>('7d');
  const [customStart, setCustomStart] = useState<string>(initial.start);
  const [customEnd, setCustomEnd] = useState<string>(initial.end);
  const [report, setReport] = useState<ReportState>(null);
  const [className, setClassName] = useState<string>('');

  // className 로드 (CSV 파일명용)
  useEffect(() => {
    fetch(`/api/v1/classes/${classId}`).then((r) => r.ok ? r.json() : null).then((json) => {
      if (json?.data?.name) setClassName(json.data.name);
    }).catch(() => {});
  }, [classId]);

  // ... 나머지 코드 동일
}
```

CSV download 부분:
```ts
function handleDownloadCsv() {
  if (report === null || report === 'loading' || report === 'error') return;
  const { content, filename } = toCsv(report, className || classId);
  // ...
}
```

`/api/v1/classes/{classId}` GET endpoint 존재 여부 확인. 만약 없으면 enrollment 목록 조회 endpoint 활용 또는 별도 endpoint 추가. 일반적으로 ClassSettingsModal 다른 탭들이 이 endpoint를 쓰므로 존재할 것임 — 확인.

- [ ] **Step 4: typecheck + lint**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 0 errors.

- [ ] **Step 5: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add apps/web/src/components/ui/ClassSettingsModal.tsx apps/web/src/components/ui/ClassSettingsModal/_lib.ts apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab.tsx
git commit -m "feat(web): wire 활동 리포트 tab in ClassSettingsModal"
```

---

## Task 8: 전체 verify + 운영 검증

- [ ] **Step 1: 전체 verify**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/api test
pnpm --filter @campfire/api typecheck
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
pnpm --filter @campfire/web test -- _lib.test
```
Expected: 모두 pass.

- [ ] **Step 2: 로컬 dev 서버 boot 검증**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/api dev > /tmp/api-p3.log 2>&1 &
pnpm --filter @campfire/web dev > /tmp/web-p3.log 2>&1 &
sleep 15
grep -E 'listening|Ready' /tmp/api-p3.log /tmp/web-p3.log
```

- [ ] **Step 3: endpoint 401 검증**

```bash
curl -s -w "\n[HTTP %{http_code}]" \
  "http://localhost:3000/api/v1/classes/cls-backend-5/activity/report?start=2026-05-06&end=2026-05-13"
```
Expected: 401 unauthorized.

- [ ] **Step 4: invalid range 검증 (401 거쳐 가야 함, 실제는 cookie 있는 환경에서)**

생략 — 서버 코드 검토로 충분 (Task 3의 validation 로직).

- [ ] **Step 5: 서버 종료**

```bash
pkill -f 'pnpm --filter @campfire/api dev'
pkill -f 'pnpm --filter @campfire/web dev'
```

- [ ] **Step 6: rebase + push + PR**

```bash
cd /private/tmp/activity-tracking-wt
git fetch origin main
git rebase origin/main
git push -u origin feature/activity-report-phase3

gh pr create --title "feat: activity tracking Phase 3 — 기간별 리포트 + CSV export" --body "$(cat <<'EOF'
## Summary

- 클래스 설정 모달 새 탭 "활동 리포트" (9번째)
- 5 메트릭: 활동시간 / 메시지수 / 비디오시간 / 채널 dwell top 3 / 출석률
- 기간: 7일/30일/90일 preset + 사용자 정의 date picker
- On-demand 집계 (신규 DB 테이블 0)
- CSV export (BOM 포함, Excel 한글 호환)
- 정렬 가능한 그리드

## Spec
docs/superpowers/specs/2026-05-12-activity-report-phase3-design.md

## Test plan
- [x] pnpm verify
- [x] _lib unit tests (CSV, range, format)
- [x] 로컬: endpoint 401 검증
- [ ] 운영 배포 후 management+ 권한 계정으로 탭 노출 + 데이터 정확성 확인

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 7: 머지 + 배포 + 운영 검증**

PR 머지 후:

```bash
cd /private/tmp/activity-tracking-wt
git fetch origin main
bash infra/deploy.sh 152.70.246.166
```

배포 완료 후:
- 운영 web 접속 → management+ 계정 → 클래스 설정 → "활동 리포트" 탭
- 7일/30일/90일/사용자 정의 전환 → 응답 정상
- 멤버별 5개 메트릭 표시 확인
- CSV 다운로드 → Excel에서 한글 정상 표시
- DB 직접 검증:

```bash
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -c \
  "SELECT user_id, COUNT(*) FROM messages WHERE channel_id IN (SELECT id FROM channels WHERE class_id='"'"'cls-backend-5'"'"') AND created_at >= NOW() - INTERVAL '"'"'7 days'"'"' AND deleted_at IS NULL GROUP BY user_id;"'
```
UI 메시지 수와 일치 여부 확인.

---

## Self-Review 결과

### 1. Spec coverage

| Spec 섹션 | Task |
|---|---|
| §3 아키텍처 (UI, API, DB queries) | T3 (API), T4/T5/T6 (UI), T7 (wire) |
| §4 데이터 모델 (기존 5 테이블 활용) | T3 (raw SQL queries) |
| §5 메트릭 정의 (5개 SQL 로직) | T3 |
| §6 API endpoint | T3 |
| §7 UI (탭 위치, layout, state, date picker, CSV) | T4, T5, T6, T7 |
| §8 Edge cases (기간 검증, 멤버 baseline, INVISIBLE, CSV sanitize) | T3 (validation), T2 (sanitize) |
| §9 테스트 (unit + 수동 통합) | T2, T8 |
| §10 다음 phase 연결점 | (코드 외 — spec에서 명시) |

### 2. Placeholder scan
- 없음. 모든 step에 실제 코드/명령/expected output 포함.

### 3. Type consistency
- `ActivityReportMemberDto` / `ActivityReportResponseDto` / `Preset` 타입 — T1에서 정의 후 T2~T6 모두 동일 import + 사용
- 함수 시그니처: `presetToRange`, `formatMinutes`, `computeAttendanceRate`, `sanitizeFilename`, `toCsv` — T2에서 정의 후 T4/T6 호출과 일치

### 4. 발견 및 수정
- Task 6 컴포넌트 props가 `className`을 받게 되어 있었으나 ClassSettingsModal이 className을 prop으로 전달 안 함 → Task 7에서 props 변경 + 컴포넌트 내부 fetch로 수정 (호출부 변경 최소화)
- Task 3에서 `Prisma.sql` import 경로 확인 필요 명시
- Task 5에서 Avatar size="xs" 미지원 가능성 명시 + 'sm' fallback 안내

플랜 완성. 8개 task. TDD 흐름 유지 (T2에서 테스트 먼저).
