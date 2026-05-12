# Activity Report Member Detail (Phase 3.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan.

**Goal:** Phase 3 활동 리포트 탭에 누락된 멤버 detail expand 추가. 행 click → 일별 활동 / 전체 채널 / 비디오 세션 list lazy fetch.

**Architecture:** 신규 endpoint `/detail` 추가 (lazy fetch). ReportTable 행 click → expand panel. 한 번에 1명 (Phase 2 패턴).

**Tech Stack:** Next.js 15, Prisma 6 ($queryRaw + window functions), TypeScript strict, vitest, Tailwind.

**Spec reference:** `docs/superpowers/specs/2026-05-12-activity-report-member-detail-design.md`

---

## File Structure

### 신규 파일

```
apps/web/src/app/api/v1/classes/[classId]/activity/report/members/[userId]/detail/
└─ route.ts                                  # GET — 멤버 상세 활동

apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/
└─ MemberDetailPanel.tsx                     # expand 패널 (일별/채널/비디오)
```

### 수정 파일

```
packages/shared/src/contracts/index.ts                 # MemberActivityDetailDto + 3 sub types
apps/web/src/components/ui/.../ClassActivityReportTab/_lib.ts       # CSS 막대 width helper + 시각 포맷
apps/web/src/components/ui/.../ClassActivityReportTab/_lib.test.ts  # 신규 helper 테스트
apps/web/src/components/ui/.../ClassActivityReportTab/ReportTable.tsx  # 행 click + expand 통합
apps/web/src/components/ui/.../ClassActivityReportTab.tsx              # detail state + lazy fetch
```

---

## Task 순서

| # | Task | 의존성 |
|---|---|---|
| 1 | Shared contracts (MemberActivityDetailDto + sub types) | — |
| 2 | _lib helpers (barWidthPercent, formatKstDateTime) + 테스트 | 1 |
| 3 | GET endpoint — /detail | 1 |
| 4 | MemberDetailPanel 컴포넌트 | 1, 2 |
| 5 | ReportTable 확장 (행 click + expand) | 4 |
| 6 | ClassActivityReportTab fetch + expandedUserId state | 5 |
| 7 | 전체 verify + 운영 검증 | 1~6 |

---

## Task 1: Shared contracts

**Files:**
- Modify: `packages/shared/src/contracts/index.ts`

- [ ] **Step 1: 타입 추가**

`packages/shared/src/contracts/index.ts` 파일 끝 (Phase 3 contracts 다음)에 추가:

```ts
// ── Activity report member detail (Phase 3.1) ────────────
// spec: 2026-05-12-activity-report-member-detail-design.md

export interface MemberDailyActivity {
  /** KST YYYY-MM-DD */
  date: string;
  activityMs: number;
  messageCount: number;
  videoMs: number;
  attended: boolean;
}

export interface MemberChannelActivity {
  channelId: string;
  channelName: string;
  /** 기간 내 channel dwell 누적 ms (닫힌 세션만). */
  dwellMs: number;
  /** 기간 내 해당 채널에 작성한 메시지 수. */
  messageCount: number;
}

export interface MemberVideoSession {
  /** VIDEO_JOIN created_at (ISO) */
  startedAt: string;
  /** join → leave 차이 (ms) */
  durationMs: number;
}

export interface MemberActivityDetailDto {
  range: { start: string; end: string; totalDays: number };
  daily: MemberDailyActivity[];
  channels: MemberChannelActivity[];
  videoSessions: MemberVideoSession[];
}

export interface MemberActivityDetailResponseDto {
  data: MemberActivityDetailDto;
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
git commit -m "feat(shared): add MemberActivityDetailDto + sub types"
```

---

## Task 2: _lib helpers (barWidthPercent, formatKstDateTime) + 테스트

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.ts`
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.test.ts`

- [ ] **Step 1: 테스트 추가 (TDD red)**

`_lib.test.ts` 파일 끝에 추가:

```ts
import { barWidthPercent, formatKstDateTime } from './_lib';

describe('barWidthPercent', () => {
  it('max=0이면 0%', () => {
    expect(barWidthPercent(0, 0)).toBe(0);
    expect(barWidthPercent(100, 0)).toBe(0);
  });
  it('value=0이면 0%', () => {
    expect(barWidthPercent(0, 1000)).toBe(0);
  });
  it('value < max', () => {
    expect(barWidthPercent(300, 1000)).toBe(30);
  });
  it('value === max', () => {
    expect(barWidthPercent(1000, 1000)).toBe(100);
  });
  it('value > max → 100%로 cap', () => {
    expect(barWidthPercent(1500, 1000)).toBe(100);
  });
});

describe('formatKstDateTime', () => {
  it('UTC 02:42 → "05-12 11:42"', () => {
    expect(formatKstDateTime('2026-05-12T02:42:00Z')).toBe('05-12 11:42');
  });
  it('null → "-"', () => {
    expect(formatKstDateTime(null)).toBe('-');
  });
});
```

- [ ] **Step 2: 테스트 실행 (실패 확인)**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web test -- ClassActivityReportTab/_lib.test
```
Expected: 새 테스트 실패 (helper 미정의).

- [ ] **Step 3: 구현 추가**

`_lib.ts` 파일 끝에 추가:

```ts
/** 막대 width % (0~100). value/max 비율. max=0이거나 value<=0이면 0. */
export function barWidthPercent(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.min(100, Math.round((value / max) * 100));
}

/** ISO 시각 → KST "MM-DD HH:mm" 표현. null → "-". */
export function formatKstDateTime(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mi = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}
```

- [ ] **Step 4: 테스트 재실행**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web test -- ClassActivityReportTab/_lib.test
```
Expected: 모든 테스트 통과 (기존 19 + 신규 7 = 26).

- [ ] **Step 5: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.ts apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.test.ts
git commit -m "feat(web): _lib — bar width + KST datetime helpers"
```

---

## Task 3: GET /detail endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/activity/report/members/[userId]/detail/route.ts`

- [ ] **Step 1: route 파일 작성**

```ts
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string; userId: string }> };

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 370;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function kstDateToUtc(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(utc - KST_OFFSET_MS);
}

function toKstDateString(d: Date): string {
  const kst = new Date(d.getTime() + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const mo = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const da = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

export const GET = withErrorHandler(async (req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId, userId } = await params;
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
  const nowUtc = new Date();
  const defaultEnd = new Date(nowUtc.getTime() + ONE_DAY_MS);
  const defaultStart = new Date(defaultEnd.getTime() - 7 * ONE_DAY_MS);
  const startUtc = startParam ? kstDateToUtc(startParam) : defaultStart;
  const endUtc = endParam ? kstDateToUtc(endParam) : defaultEnd;

  if (!startUtc || !endUtc) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'start/end는 YYYY-MM-DD 형식' } }, { status: 400 });
  }
  if (startUtc.getTime() >= endUtc.getTime()) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'start는 end보다 이전' } }, { status: 400 });
  }
  const totalDays = Math.round((endUtc.getTime() - startUtc.getTime()) / ONE_DAY_MS);
  if (totalDays > MAX_RANGE_DAYS) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `최대 ${MAX_RANGE_DAYS}일` } }, { status: 400 });
  }

  const videoTarget = `class-${classId}`;

  const [activityDailyRows, messageDailyRows, videoDailyRows, attendanceDailyRows, channelRows, videoSessionRows, channelNames] = await Promise.all([
    // 1. 일별 활동 ms (KST 기준 DATE)
    prisma.$queryRaw<Array<{ date: string; activity_ms: bigint }>>(Prisma.sql`
      SELECT TO_CHAR((started_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS date,
             SUM(
               CASE WHEN ended_at IS NULL
                 THEN (EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000)::bigint
                 ELSE duration_ms::bigint
               END
             )::bigint AS activity_ms
      FROM activity_sessions
      WHERE class_id = ${classId} AND user_id = ${userId}
        AND started_at >= ${startUtc} AND started_at < ${endUtc}
      GROUP BY date
    `),

    // 2. 일별 메시지 수
    prisma.$queryRaw<Array<{ date: string; message_count: bigint }>>(Prisma.sql`
      SELECT TO_CHAR((m.created_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS date,
             COUNT(*)::bigint AS message_count
      FROM messages m
      JOIN channels c ON c.id = m.channel_id
      WHERE c.class_id = ${classId} AND m.user_id = ${userId}
        AND m.created_at >= ${startUtc} AND m.created_at < ${endUtc}
        AND m.deleted_at IS NULL
      GROUP BY date
    `),

    // 3. 일별 비디오 시간
    prisma.$queryRaw<Array<{ date: string; video_ms: bigint }>>(Prisma.sql`
      WITH events AS (
        SELECT action, created_at,
               LAG(action) OVER (ORDER BY created_at) AS prev_action,
               LAG(created_at) OVER (ORDER BY created_at) AS prev_at
        FROM audit_logs
        WHERE target = ${videoTarget} AND user_id = ${userId}
          AND action IN ('VIDEO_JOIN', 'VIDEO_LEAVE')
          AND created_at >= ${startUtc} AND created_at < ${endUtc}
      )
      SELECT TO_CHAR((prev_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS date,
             SUM((EXTRACT(EPOCH FROM (created_at - prev_at)) * 1000)::bigint)::bigint AS video_ms
      FROM events
      WHERE action = 'VIDEO_LEAVE' AND prev_action = 'VIDEO_JOIN'
      GROUP BY date
    `),

    // 4. 일별 출석 여부 (joined_at)
    prisma.$queryRaw<Array<{ date: string }>>(Prisma.sql`
      SELECT DISTINCT TO_CHAR((joined_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS date
      FROM attendance
      WHERE class_id = ${classId} AND user_id = ${userId}
        AND joined_at >= ${startUtc} AND joined_at < ${endUtc}
    `),

    // 5. 전체 채널 dwell + message count
    prisma.$queryRaw<Array<{ channel_id: string; dwell_ms: bigint; message_count: bigint }>>(Prisma.sql`
      WITH dwell AS (
        SELECT channel_id, SUM(duration_ms)::bigint AS dwell_ms
        FROM channel_dwell_sessions
        WHERE class_id = ${classId} AND user_id = ${userId}
          AND started_at >= ${startUtc} AND started_at < ${endUtc}
          AND ended_at IS NOT NULL
        GROUP BY channel_id
      ),
      msgs AS (
        SELECT m.channel_id, COUNT(*)::bigint AS message_count
        FROM messages m
        JOIN channels c ON c.id = m.channel_id
        WHERE c.class_id = ${classId} AND m.user_id = ${userId}
          AND m.created_at >= ${startUtc} AND m.created_at < ${endUtc}
          AND m.deleted_at IS NULL
        GROUP BY m.channel_id
      )
      SELECT COALESCE(d.channel_id, m.channel_id) AS channel_id,
             COALESCE(d.dwell_ms, 0)::bigint AS dwell_ms,
             COALESCE(m.message_count, 0)::bigint AS message_count
      FROM dwell d
      FULL OUTER JOIN msgs m ON m.channel_id = d.channel_id
    `),

    // 6. 최근 10개 비디오 세션 (JOIN-LEAVE 쌍, startedAt desc)
    prisma.$queryRaw<Array<{ started_at: Date; duration_ms: bigint }>>(Prisma.sql`
      WITH events AS (
        SELECT action, created_at,
               LAG(action) OVER (ORDER BY created_at) AS prev_action,
               LAG(created_at) OVER (ORDER BY created_at) AS prev_at
        FROM audit_logs
        WHERE target = ${videoTarget} AND user_id = ${userId}
          AND action IN ('VIDEO_JOIN', 'VIDEO_LEAVE')
          AND created_at >= ${startUtc} AND created_at < ${endUtc}
      )
      SELECT prev_at AS started_at,
             (EXTRACT(EPOCH FROM (created_at - prev_at)) * 1000)::bigint AS duration_ms
      FROM events
      WHERE action = 'VIDEO_LEAVE' AND prev_action = 'VIDEO_JOIN'
      ORDER BY prev_at DESC
      LIMIT 10
    `),

    // 7. 채널 이름
    prisma.channel.findMany({ where: { classId }, select: { id: true, name: true } }),
  ]);

  const activityDailyMap = new Map(activityDailyRows.map((r) => [r.date, Number(r.activity_ms)]));
  const messageDailyMap = new Map(messageDailyRows.map((r) => [r.date, Number(r.message_count)]));
  const videoDailyMap = new Map(videoDailyRows.map((r) => [r.date, Number(r.video_ms)]));
  const attendedSet = new Set(attendanceDailyRows.map((r) => r.date));
  const channelNameMap = new Map(channelNames.map((c) => [c.id, c.name]));

  // 일별 array — 전체 기간 채우기 (활동 0인 날도 포함)
  const daily: Array<{ date: string; activityMs: number; messageCount: number; videoMs: number; attended: boolean }> = [];
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startUtc.getTime() + i * ONE_DAY_MS);
    const dateStr = toKstDateString(d);
    daily.push({
      date: dateStr,
      activityMs: activityDailyMap.get(dateStr) ?? 0,
      messageCount: messageDailyMap.get(dateStr) ?? 0,
      videoMs: videoDailyMap.get(dateStr) ?? 0,
      attended: attendedSet.has(dateStr),
    });
  }

  const channels = channelRows
    .map((r) => ({
      channelId: r.channel_id,
      channelName: channelNameMap.get(r.channel_id) ?? '(삭제됨)',
      dwellMs: Number(r.dwell_ms),
      messageCount: Number(r.message_count),
    }))
    .filter((c) => c.dwellMs > 0 || c.messageCount > 0)
    .sort((a, b) => b.dwellMs - a.dwellMs);

  const videoSessions = videoSessionRows.map((r) => ({
    startedAt: r.started_at.toISOString(),
    durationMs: Number(r.duration_ms),
  }));

  return NextResponse.json({
    data: {
      range: { start: toKstDateString(startUtc), end: toKstDateString(endUtc), totalDays },
      daily,
      channels,
      videoSessions,
    },
  });
});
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
git add 'apps/web/src/app/api/v1/classes/[classId]/activity/report/members/[userId]/detail/route.ts'
git commit -m "feat(web): add member activity detail endpoint"
```

---

## Task 4: MemberDetailPanel 컴포넌트

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/MemberDetailPanel.tsx`

- [ ] **Step 1: 컴포넌트 작성**

```tsx
'use client';

import { Loader2 } from 'lucide-react';
import type { MemberActivityDetailDto } from '@campfire/shared';
import { formatMinutes, barWidthPercent, formatKstDateTime } from './_lib';

export type MemberDetailState = MemberActivityDetailDto | 'loading' | 'error' | undefined;

interface Props {
  state: MemberDetailState;
}

export function MemberDetailPanel({ state }: Props) {
  if (state === undefined || state === 'loading') {
    return (
      <div className="flex items-center gap-2 border-t border-[#202225] bg-[#1f2024] px-3 py-2 text-xs text-zinc-500">
        <Loader2 className="animate-spin" size={12} /> 상세 정보 불러오는 중...
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div className="border-t border-[#202225] bg-[#1f2024] px-3 py-2 text-xs text-red-400">
        상세 정보 로드 실패
      </div>
    );
  }

  const maxActivity = state.daily.reduce((m, d) => Math.max(m, d.activityMs), 0);

  return (
    <div className="space-y-3 border-t border-[#202225] bg-[#1f2024] px-3 py-3">
      {/* 일별 활동 */}
      <div>
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
          일별 활동 ({state.range.totalDays}일)
        </div>
        <ul className="space-y-0.5">
          {state.daily.map((d) => (
            <li key={d.date} className="grid grid-cols-[80px_1fr_80px] items-center gap-2 text-[11px]">
              <span className="text-zinc-400">
                {d.date.slice(5)}
                {d.attended && <span className="ml-1 text-green-500">●</span>}
              </span>
              <div className="h-2 overflow-hidden rounded bg-zinc-800">
                <div
                  className="h-full bg-orange-500/70 transition-all"
                  style={{ width: `${barWidthPercent(d.activityMs, maxActivity)}%` }}
                />
              </div>
              <span className="text-right text-zinc-400">
                {formatMinutes(d.activityMs)}
                {d.messageCount > 0 && <span className="ml-1 text-zinc-600">·{d.messageCount}msg</span>}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* 채널별 활동 */}
      {state.channels.length > 0 && (
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
            채널별 활동
          </div>
          <table className="w-full text-[11px]">
            <thead className="text-zinc-500">
              <tr>
                <th className="text-left">채널</th>
                <th className="text-right">시간</th>
                <th className="text-right">메시지</th>
              </tr>
            </thead>
            <tbody>
              {state.channels.map((c) => (
                <tr key={c.channelId} className="text-zinc-400">
                  <td className="truncate">#{c.channelName}</td>
                  <td className="text-right">{formatMinutes(c.dwellMs)}</td>
                  <td className="text-right">{c.messageCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 비디오 세션 */}
      {state.videoSessions.length > 0 && (
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
            최근 비디오 세션 ({state.videoSessions.length}개)
          </div>
          <ul className="space-y-0.5">
            {state.videoSessions.map((v, idx) => (
              <li key={idx} className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>{formatKstDateTime(v.startedAt)}</span>
                <span>{formatMinutes(v.durationMs)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {state.channels.length === 0 && state.videoSessions.length === 0 && (
        <div className="text-[11px] text-zinc-500">
          채널/비디오 활동이 없습니다.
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
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/MemberDetailPanel.tsx
git commit -m "feat(web): member detail panel — 일별/채널/비디오 expand"
```

---

## Task 5: ReportTable 확장 (행 click + expand)

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/ReportTable.tsx`

- [ ] **Step 1: import 추가**

상단 import에 추가:

```tsx
import { MemberDetailPanel, type MemberDetailState } from './MemberDetailPanel';
```

`Props` interface 확장:

```tsx
interface Props {
  members: ActivityReportMemberDto[];
  totalDays: number;
  /** userId → detail state map (undefined = 미fetch) */
  detailMap: Map<string, MemberDetailState>;
  /** 현재 펼친 사용자 (null = 모두 collapse) */
  expandedUserId: string | null;
  /** 행 click handler — toggle expand */
  onRowClick: (userId: string) => void;
}
```

- [ ] **Step 2: 함수 시그니처 + 렌더 갱신**

```tsx
export function ReportTable({ members, totalDays, detailMap, expandedUserId, onRowClick }: Props) {
  // ... 기존 useState/useMemo/handleSort 그대로 ...

  return (
    <div className="overflow-x-auto rounded-lg border border-[#202225]">
      <table className="w-full text-xs">
        <thead className="bg-[#2c2e35] text-zinc-400">
          {/* ... 기존 thead 그대로 ... */}
        </thead>
        <tbody>
          {sortedMembers.map((m) => {
            const isExpanded = expandedUserId === m.userId;
            return (
              <>
                <tr
                  key={m.userId}
                  className="cursor-pointer border-t border-[#202225] hover:bg-[#2c2e35]/50"
                  onClick={() => onRowClick(m.userId)}
                  aria-expanded={isExpanded}
                >
                  {/* ... 기존 td들 그대로 ... */}
                </tr>
                {isExpanded && (
                  <tr key={`${m.userId}-detail`}>
                    <td colSpan={6} className="p-0">
                      <MemberDetailPanel state={detailMap.get(m.userId)} />
                    </td>
                  </tr>
                )}
              </>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
```

주의: React `<>...</>` fragment 키 처리 + `colSpan={6}` (현재 6개 컬럼: 이름/활동/메시지/비디오/주요채널/출석).

- [ ] **Step 3: typecheck + lint**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 0 errors.

만약 Fragment에 key가 필요하다고 typescript가 에러를 던지면 다음 형식으로:

```tsx
return [
  <tr key={m.userId} ...>...</tr>,
  isExpanded && <tr key={`${m.userId}-detail`}>...</tr>,
];
```

배열 반환은 type 이슈 있으니, `React.Fragment` 명시 사용:

```tsx
import { Fragment } from 'react';
// ...
<Fragment key={m.userId}>
  <tr ...>...</tr>
  {isExpanded && <tr>...</tr>}
</Fragment>
```

- [ ] **Step 4: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/ReportTable.tsx
git commit -m "feat(web): ReportTable — 행 click + expand detail panel"
```

---

## Task 6: ClassActivityReportTab fetch + state

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab.tsx`

- [ ] **Step 1: state + fetch 함수 추가**

기존 컴포넌트의 state 영역에 추가:

```tsx
import type { MemberDetailState } from './ClassActivityReportTab/MemberDetailPanel';
import type { MemberActivityDetailResponseDto } from '@campfire/shared';

// state 추가
const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
const [detailMap, setDetailMap] = useState<Map<string, MemberDetailState>>(new Map());
```

기존 useCallback fetch 다음에 추가:

```tsx
const fetchMemberDetail = useCallback(async (userId: string) => {
  const range = preset === 'custom'
    ? { start: customStart, end: customEnd }
    : presetToRange(preset);

  setDetailMap((prev) => new Map(prev).set(userId, 'loading'));
  try {
    const res = await fetch(
      `/api/v1/classes/${classId}/activity/report/members/${userId}/detail?start=${range.start}&end=${range.end}`
    );
    if (!res.ok) {
      setDetailMap((prev) => new Map(prev).set(userId, 'error'));
      return;
    }
    const json = (await res.json()) as MemberActivityDetailResponseDto;
    setDetailMap((prev) => new Map(prev).set(userId, json.data));
  } catch {
    setDetailMap((prev) => new Map(prev).set(userId, 'error'));
  }
}, [classId, preset, customStart, customEnd]);

const handleRowClick = useCallback((userId: string) => {
  if (expandedUserId === userId) {
    setExpandedUserId(null);
    return;
  }
  setExpandedUserId(userId);
  if (!detailMap.has(userId)) {
    void fetchMemberDetail(userId);
  }
}, [expandedUserId, detailMap, fetchMemberDetail]);
```

기존 handleRangeChange를 다음으로 교체 (range 변경 시 detail cache 초기화):

```tsx
function handleRangeChange(next: { preset: Preset; customStart: string; customEnd: string }) {
  setPreset(next.preset);
  setCustomStart(next.customStart);
  setCustomEnd(next.customEnd);
  // range 변경 시 detail cache + expand 상태 초기화 (stale data 방지)
  setDetailMap(new Map());
  setExpandedUserId(null);
}
```

- [ ] **Step 2: ReportTable에 prop 전달**

기존 ReportTable 호출 부분:

```tsx
<ReportTable members={report.data.members} totalDays={report.data.range.totalDays} />
```

이걸 다음으로 교체:

```tsx
<ReportTable
  members={report.data.members}
  totalDays={report.data.range.totalDays}
  detailMap={detailMap}
  expandedUserId={expandedUserId}
  onRowClick={handleRowClick}
/>
```

- [ ] **Step 3: typecheck + lint**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 0 errors.

- [ ] **Step 4: 커밋**

```bash
cd /private/tmp/activity-tracking-wt
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab.tsx
git commit -m "feat(web): wire member detail expand in report tab"
```

---

## Task 7: 전체 verify + 운영 검증

- [ ] **Step 1: 전체 verify**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/api test
pnpm --filter @campfire/api typecheck
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
pnpm --filter @campfire/web test -- ClassActivityReportTab/_lib.test
```
Expected: 모두 pass.

- [ ] **Step 2: 로컬 boot + 401 검증**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/api dev > /tmp/api-p3-1.log 2>&1 &
pnpm --filter @campfire/web dev > /tmp/web-p3-1.log 2>&1 &
sleep 15
curl -s -w "\n[HTTP %{http_code}]" \
  "http://localhost:3000/api/v1/classes/cls-backend-5/activity/report/members/some-user-id/detail?start=2026-05-06&end=2026-05-13"
```
Expected: 401 unauthorized.

```bash
pkill -f 'pnpm --filter @campfire/api dev'
pkill -f 'pnpm --filter @campfire/web dev'
```

- [ ] **Step 3: rebase + push + PR**

```bash
cd /private/tmp/activity-tracking-wt
git fetch origin main
git rebase origin/main
git push -u origin feature/activity-report-member-detail

gh pr create --title "feat: activity report — 멤버 detail expand (Phase 3.1)" --body "$(cat <<'EOF'
## Summary

Phase 3 활동 리포트 탭에 누락된 멤버 detail expand 추가.

- 신규 endpoint `/api/v1/classes/[id]/activity/report/members/[userId]/detail?start=&end=`
- ReportTable 행 click → expand → 일별 활동 막대 + 채널별 활동 + 비디오 세션 list
- 한 번에 1명 (Phase 2 패턴)
- 신규 DB 변경 0

## Background
Phase 3 brainstorming에서 누락된 요구사항 보완. Phase 2 "수강생 현황" 탭의 expand 패턴을 Phase 3 report 탭에 마저 적용.

## Spec
docs/superpowers/specs/2026-05-12-activity-report-member-detail-design.md

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 4: 머지 + 배포**

PR 머지 후:

```bash
cd /private/tmp/activity-tracking-wt
git fetch origin main
bash infra/deploy.sh 152.70.246.166
```

배포 후 운영에서:
- management+ 권한 계정 → 클래스 설정 → "활동 리포트" 탭
- 멤버 행 click → expand 영역에 일별 활동 막대 + 채널 list + 비디오 세션 list 노출
- 다른 멤버 행 click → 이전 collapse, 새 멤버 expand
- 기간 변경 → 모든 expand close + detail cache 초기화
