# Activity Tracking Phase 4b — Visualization Implementation Plan (v2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phase 4a로 신뢰성 회복된 활동 데이터를 시각화한다. 강사·매니저가 "누가 지금 어디 있나" 실시간 확인 + 기간별 활동 패턴(요일×시간 heatmap / 일별 시계열 / 채널 popularity / 멤버 timeline)을 한눈에 본다. 어드민은 전사 모니터링 페이지에서 모든 클래스 동접·LiveKit 라이브 룸을 본다.

**Architecture:** recharts 도입(LineChart/BarChart). heatmap·timeline은 SVG 직접 그리기(gantt-like 표현 recharts 부적합). 차트 데이터는 단일 aggregated endpoint `/activity/dashboard?start=&end=`로 1회 fetch (range 변경 시에만 refetch). socket `dwell:update` event를 `useDwellUpdate` hook으로 받아 `ClassActivityTab` 카드 grid 실시간 갱신 (30s polling fallback). ClassActivityTab modal open 시 `socket.join('class:${classId}')` 필수. `/admin/monitoring`은 globalRole=ADMIN 전용 + 30s polling.

**Tech Stack:** Next.js 15 App Router, recharts 2.x, TypeScript strict, Prisma 6, vitest, Tailwind CSS.

**Spec:** `docs/superpowers/specs/2026-05-17-activity-tracking-phase4-monitoring-design.md`

**확정된 정책 (사용자 결정 2026-05-17 v1 검토 후 v2):**
| 항목 | 결정 |
|---|---|
| 차트 라이브러리 | **recharts** (LineChart/BarChart). heatmap·timeline은 SVG 직접 (gantt/grid가 recharts에 부적합) |
| 차트 데이터 fetch | **단일 aggregated API** `/activity/dashboard?start=&end=` — 한 번 fetch로 heatmap/timeseries/timeline 동시 반환. popularity는 기존 `/activity/report` 응답 재사용 |
| Timeline range cap | **range max 30일 강제** — frontend에서 31일 이상 선택 시 차단 + API에서도 거부 |
| DM 표시 정책 | **미표시** — ClassActivityTab은 본 클래스 활동만. DM 활성 dwell이면 currentLocation.type 자체를 null 취급 |
| 모니터링 페이지 위치 | 클래스 모달 "수강생 현황" 탭 + `/admin/monitoring` 둘 다 |
| 현재 위치 카드 범위 | **현재 클래스 한정** (DM 미표시 정책과 일관) |
| `/admin/monitoring` 권한 | **globalRole=ADMIN만** (page.tsx 서버 컴포넌트에서 `session.user.role` 체크 → redirect) |
| UI 새로고침 | socket `dwell:update` push + 30s polling fallback. modal close 시 cleanup |
| heartbeat 60s / LoungePosition 30s | Phase 4a 결정 유지 |

**Scope (Phase 4b):**
- recharts 도입
- 시각화 5종 (heatmap, 시계열, popularity, 현재 위치 카드, 멤버 timeline)
- ClassActivityTab 카드 grid 재편 + 실시간 wire (DM 미표시)
- ClassActivityReportTab 차트 4종 wire (단일 dashboard API)
- `/admin/monitoring` 전사 페이지

**Out of scope (Phase 4c/이후):**
- 신규 기능 도입 시 모니터링 체크리스트 CLAUDE.md/PR template 반영 (Phase 4c)
- DM dwell:update 상대방 broadcast / 상대 닉네임 lookup
- 알림 (3일 무활동 push 등)
- attendance 자동 마킹
- Timeline virtualization (range 30일 cap으로 충분)

---

## File Structure

### 신규 파일

```
apps/web/src/components/ui/charts/
├─ recharts-theme.ts                                # 다크 테마 컬러/축
├─ MonitoringHeatmap.tsx                            # SVG 7×24 grid
├─ MonitoringHeatmap.test.tsx
├─ MonitoringTimeSeries.tsx                         # recharts LineChart
├─ MonitoringTimeSeries.test.tsx
├─ MonitoringChannelPopularity.tsx                  # recharts BarChart (horizontal)
├─ MonitoringChannelPopularity.test.tsx
├─ MonitoringMemberTimeline.tsx                     # SVG gantt-like
├─ MonitoringMemberTimeline.test.tsx
└─ EmptyChart.tsx                                   # 0-row 공통 placeholder

apps/web/src/components/ui/CurrentLocationCard.tsx
apps/web/src/components/ui/CurrentLocationCard.test.tsx

apps/web/src/hooks/
├─ useDwellUpdate.ts                                # campfire:dwell:update reducer
├─ useDwellUpdate.test.ts
├─ useClassRoom.ts                                  # socket.join('class:${classId}') + cleanup
└─ useClassRoom.test.ts

apps/web/src/app/admin/monitoring/
└─ page.tsx                                         # globalRole=ADMIN 가드 + 클라이언트 컴포넌트

apps/web/src/app/api/v1/admin/monitoring/
└─ route.ts                                         # 전사 동접/룸 요약

apps/web/src/app/api/v1/classes/[classId]/activity/dashboard/
└─ route.ts                                         # heatmap + timeseries + timeline aggregated
```

### 수정 파일

```
apps/web/package.json                               # recharts
apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx
                                                    # 카드 grid + useDwellUpdate + useClassRoom + 30s polling cleanup
apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab.tsx
                                                    # range max 30일 강제 + dashboard 1 fetch + 4 chart 컴포넌트 wire
apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/RangeSelector.tsx
                                                    # 31일 이상 disabled / 경고
apps/web/src/app/admin/layout.tsx                   # /monitoring nav 항목 추가
packages/shared/src/contracts/index.ts              # DashboardResponseDto + 차트별 DTO + MonitoringSummaryDto
```

---

## Task 순서

| # | Task | 의존성 |
|---|---|---|
| 1 | recharts 의존성 + 다크 테마 헬퍼 + EmptyChart 컴포넌트 | — |
| 2 | Shared contracts (DashboardResponseDto, MonitoringSummaryDto 등) | — |
| 3 | useDwellUpdate hook (DM skip) + 테스트 | 2 |
| 4 | useClassRoom hook (socket.join + cleanup) + 테스트 | — |
| 5 | CurrentLocationCard 컴포넌트 (DM 미표시) + 테스트 | 2, 3 |
| 6 | ClassActivityTab 카드 grid 재편 + 실시간 wire + cleanup | 3, 4, 5 |
| 7 | `/activity/dashboard` aggregated API + 단위 테스트 | 2 |
| 8 | MonitoringHeatmap (SVG) + 테스트 | 1, 2 |
| 9 | MonitoringTimeSeries (recharts LineChart) + 테스트 | 1, 2 |
| 10 | MonitoringChannelPopularity (recharts BarChart) + 테스트 | 1, 2 |
| 11 | MonitoringMemberTimeline (SVG, max 30일 cap) + 테스트 | 1, 2 |
| 12 | ClassActivityReportTab — range cap + dashboard fetch + 4 chart wire | 7, 8, 9, 10, 11 |
| 13 | admin monitoring API | 2 |
| 14 | `/admin/monitoring` 페이지 (globalRole=ADMIN 가드 + 30s polling) | 13 |
| 15 | 전체 verify + bundle size 측정 + 운영 검증 | 1~14 |

---

## Task 1: recharts 의존성 + 다크 테마 헬퍼 + EmptyChart

**Files:**
- Modify: `apps/web/package.json`
- Create: `apps/web/src/components/ui/charts/recharts-theme.ts`
- Create: `apps/web/src/components/ui/charts/EmptyChart.tsx`

- [ ] **Step 1: 의존성 추가**

```bash
pnpm --filter @campfire/web add recharts
```

- [ ] **Step 2: 다크 테마 헬퍼**

```ts
export const CHART_COLORS = {
  primary: '#f97316',    // orange-500
  secondary: '#fb923c',
  axis: '#a1a1aa',       // zinc-400
  grid: '#3f3f46',       // zinc-700
  tooltipBg: '#27272a',  // zinc-800
  tooltipBorder: '#52525b',
  text: '#fafafa',
  // type별 색 (popularity bar, timeline color)
  CHAT_CHANNEL: '#3b82f6',
  VOICE_CHANNEL: '#a855f7',
  LOUNGE: '#10b981',
  VIDEO_LECTURE: '#f59e0b',
  DM: '#ef4444',
} as const;

export const HEATMAP_SCALE = [
  '#1e1f22', '#3b1f1f', '#5b2f17', '#7e4115', '#a55313', '#cf6610', '#f97316',
] as const;

export const COMMON_AXIS_PROPS = {
  stroke: CHART_COLORS.axis,
  tick: { fill: CHART_COLORS.axis, fontSize: 11 },
  axisLine: { stroke: CHART_COLORS.grid },
} as const;
```

- [ ] **Step 3: EmptyChart 공통 placeholder**

```tsx
export function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center rounded border border-dashed border-zinc-700 p-8 text-sm text-zinc-500">
      {message}
    </div>
  );
}
```

- [ ] **Step 4: 빌드 검증 (bundle size baseline 캡처)**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web build 2>&1 | grep -E "First Load|app/admin|/classes" | head -20
```

build 출력의 "First Load JS" 수치를 plan task 15 verify 시 비교용 baseline으로 메모.

---

## Task 2: Shared contracts

**Files:** Modify `packages/shared/src/contracts/index.ts`

- [ ] **Step 1: DTO 추가**

```ts
export interface HeatmapBucketDto {
  dayOfWeek: number;   // 0=Sun ~ 6=Sat (KST)
  hour: number;        // 0-23 (KST)
  durationSec: number;
}

export interface TimeSeriesPointDto {
  date: string;        // YYYY-MM-DD (KST)
  durationSec: number;
  uniqueUsers: number;
}

export interface TimelineSessionDto {
  userId: string;
  type: DwellType;
  targetId: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface TimelineMemberDto {
  userId: string;
  name: string;
}

// 단일 aggregated dashboard response — heatmap + timeseries + timeline 한 번에
export interface ActivityDashboardResponseDto {
  heatmap: HeatmapBucketDto[];
  timeseries: TimeSeriesPointDto[];
  timeline: {
    members: TimelineMemberDto[];
    sessions: TimelineSessionDto[];
  };
  rangeStart: string;  // ISO
  rangeEnd: string;
}

export interface MonitoringSummaryDto {
  classes: {
    classId: string;
    className: string;
    activeUserCount: number;
    chatActiveCount: number;
    voiceActiveCount: number;
    loungeActiveCount: number;
    videoActiveCount: number;
  }[];
  totalActiveUsers: number;
  liveRooms: {
    name: string;
    kind: 'video' | 'lounge';
    classId: string;
    participantCount: number;
  }[];
  capturedAt: string;
}

export const DASHBOARD_RANGE_MAX_DAYS = 30;
```

- [ ] **Step 2: typecheck**

---

## Task 3: useDwellUpdate hook (DM skip)

**Files:**
- Create: `apps/web/src/hooks/useDwellUpdate.ts`
- Create: `apps/web/src/hooks/useDwellUpdate.test.ts`

DM 정책에 따라 type='DM' 이벤트는 reducer에서 skip (Map 변경 없음).

- [ ] **Step 1: 시그니처 + reducer**

```ts
import type { DwellUpdateEventDto, CurrentLocationDto } from '@campfire/shared';

export function useDwellUpdate(
  initialMembers: { userId: string; currentLocation: CurrentLocationDto }[],
): Map<string, CurrentLocationDto>;
```

내부:
- useReducer로 Map<userId, CurrentLocationDto> 관리
- window event `campfire:dwell:update` 받아 dispatch
- **DM 케이스 skip** — `if (payload.type === 'DM') return state;`
- action='open': location 갱신, type-별 fallback label ('#채널' / '🔊 채널' / '라운지' / '강의실' — DM 제외)
- action='close': type/targetId 매치하는 active location이면 null로 reset, 아니면 무시
- 정확한 채널명은 다음 30s polling fetch로 보정 (label은 polling 응답이 진실)

- [ ] **Step 2: 테스트**

```ts
describe('useDwellUpdate', () => {
  it('initial Map from props', ...);
  it('open updates user location with type fallback label', ...);
  it('DM event is skipped (no Map update)', ...);
  it('close clears matching active location', ...);
  it('close mismatched target is ignored', ...);
  it('event for unknown user adds entry to map', ...);
  it('cleanup removes window listener on unmount', ...);
});
```

---

## Task 4: useClassRoom hook (socket.join + cleanup)

**Files:**
- Create: `apps/web/src/hooks/useClassRoom.ts`
- Create: `apps/web/src/hooks/useClassRoom.test.ts`

`dwell-emitter`가 classId 기준 `class:${classId}` room으로 broadcast하므로 클라이언트가 해당 room을 join해야 이벤트 수신.

- [ ] **Step 1: 시그니처**

```ts
import { useEffect } from 'react';
import type { Socket } from 'socket.io-client';

export function useClassRoom(socket: Socket | null, classId: string | null) {
  useEffect(() => {
    if (!socket || !classId) return;
    socket.emit('class:room:join', { classId });
    return () => {
      socket.emit('class:room:leave', { classId });
    };
  }, [socket, classId]);
}
```

apps/api 측에 `class:room:join` / `class:room:leave` 이벤트 handler 추가 필요 — chat-handler 또는 presence-handler에 정의. 한 줄짜리:
```ts
socket.on('class:room:join', ({ classId }) => {
  if (typeof classId === 'string') socket.join(`class:${classId}`);
});
socket.on('class:room:leave', ({ classId }) => {
  if (typeof classId === 'string') socket.leave(`class:${classId}`);
});
```

- [ ] **Step 2: apps/api에 핸들러 추가** (presence-handler.ts에 위치 — 다른 room join 패턴과 동일 위치)
- [ ] **Step 3: 테스트** (mock socket emit 호출 검증)

---

## Task 5: CurrentLocationCard (DM 미표시)

**Files:**
- Create: `apps/web/src/components/ui/CurrentLocationCard.tsx`
- Create: `apps/web/src/components/ui/CurrentLocationCard.test.tsx`

스펙 §5.3 디자인:

```
┌─ 김학생 ●ONLINE────────────┐
│ 📍 #일반 채널 (45분째)      │
│ 또는                        │
│ 📍 라운지 (1시간 12분)      │
│                             │
│ 오늘 누적 4시간 12분         │
│ 마지막 활동 방금             │
└─────────────────────────────┘
```

- [ ] **Step 1: Props**

```ts
interface CurrentLocationCardProps {
  member: ActivityMemberDto;
}
```

규칙:
- `derivedStatus` → 상태 dot 색 (ONLINE=초록, IDLE=노랑, DND=빨강, INVISIBLE/OFFLINE=회색)
- `currentLocation.type === null` 또는 **type === 'DM'** → "활동 없음" 표시
- 체류 시간 = now - startedAt (분/시간 포맷)
- todayDurationSec / lastActiveAt 기존 필드 그대로 표시

- [ ] **Step 2: 테스트**

- 각 type 라벨 표시
- DM 받아도 "활동 없음"으로 표시
- 상태 색 매핑
- null currentLocation
- 분/시간 포맷

---

## Task 6: ClassActivityTab 카드 grid 재편 + 실시간 wire

**Files:** Modify `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx`

표 → 카드 grid (`grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4`).

- [ ] **Step 1: 기존 정렬/필터 UI 유지**

기존 `sortMembers` 등 컨트롤이 있으면 카드 grid 위에 그대로 배치. 표 row → 카드 1장으로만 변경, 정렬/필터 로직 보존.

- [ ] **Step 2: 실시간 wire**

```ts
import { useSocket } from '@/features/chat/hooks/useSocket';
import { useClassRoom } from '@/hooks/useClassRoom';
import { useDwellUpdate } from '@/hooks/useDwellUpdate';

// 안에서
const { socket } = useSocket();
useClassRoom(socket, classId);  // class:{classId} room join + cleanup

const initialMembers = membersFromApi.map(m => ({ userId: m.userId, currentLocation: m.currentLocation }));
const liveLocations = useDwellUpdate(initialMembers);

const merged = membersFromApi.map(m => ({
  ...m,
  currentLocation: liveLocations.get(m.userId) ?? m.currentLocation,
}));
```

- [ ] **Step 3: 30s polling fallback + cleanup**

```ts
useEffect(() => {
  if (!classId) return;
  const id = setInterval(() => { void refetch(); }, 30_000);
  return () => clearInterval(id);
}, [classId, refetch]);
```

modal close 시 (컴포넌트 unmount) cleanup 자동 동작 — useEffect return.

- [ ] **Step 4: grid + 카드**

```tsx
<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
  {merged.map(m => <CurrentLocationCard key={m.userId} member={m} />)}
</div>
```

- [ ] **Step 5: 테스트**

기존 `_lib.test.ts` 통과 + (가능하면) 카드 grid render 테스트 추가.

---

## Task 7: /activity/dashboard aggregated API

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/activity/dashboard/route.ts`

GET `?start=YYYY-MM-DD&end=YYYY-MM-DD`. range > 30일이면 400.

응답: `ActivityDashboardResponseDto` (heatmap + timeseries + timeline).

- [ ] **Step 1: 권한 + range validation**

```ts
const start = new Date(params.start);
const end = new Date(params.end);
if ((end.getTime() - start.getTime()) > DASHBOARD_RANGE_MAX_DAYS * 86400_000) {
  return NextResponse.json({ error: { code: 'RANGE_TOO_LARGE', message: 'Max 30 days' } }, { status: 400 });
}
```

권한: enrollment + isManagementRole 또는 ADMIN.

- [ ] **Step 2: 세 query 병렬 실행**

```ts
const [heatmap, timeseries, sessions, members] = await Promise.all([
  prisma.$queryRaw<HeatmapBucketDto[]>`
    SELECT
      EXTRACT(DOW FROM (started_at AT TIME ZONE 'Asia/Seoul'))::int AS "dayOfWeek",
      EXTRACT(HOUR FROM (started_at AT TIME ZONE 'Asia/Seoul'))::int AS "hour",
      SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at)))::int AS "durationSec"
    FROM dwell_sessions
    WHERE class_id = ${classId} AND started_at >= ${start} AND started_at < ${end}
    GROUP BY 1, 2
    ORDER BY 1, 2;
  `,
  prisma.$queryRaw<TimeSeriesPointDto[]>`
    SELECT
      TO_CHAR(date_trunc('day', started_at AT TIME ZONE 'Asia/Seoul'), 'YYYY-MM-DD') AS "date",
      SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at)))::int AS "durationSec",
      COUNT(DISTINCT user_id)::int AS "uniqueUsers"
    FROM dwell_sessions
    WHERE class_id = ${classId} AND started_at >= ${start} AND started_at < ${end}
    GROUP BY 1
    ORDER BY 1;
  `,
  prisma.dwellSession.findMany({
    where: { classId, startedAt: { gte: start, lt: end } },
    select: { userId: true, type: true, targetId: true, startedAt: true, endedAt: true },
    orderBy: { startedAt: 'asc' },
  }),
  prisma.enrollment.findMany({
    where: { classId },
    select: { userId: true, user: { select: { name: true } } },
  }),
]);
```

- [ ] **Step 3: 응답 조립 + 단위 테스트**

range > 30일 → 400 / 정상 응답 shape / 0건 → 빈 배열들

---

## Task 8: MonitoringHeatmap (SVG)

**Files:**
- Create: `apps/web/src/components/ui/charts/MonitoringHeatmap.tsx`
- Create: `apps/web/src/components/ui/charts/MonitoringHeatmap.test.tsx`

- [ ] **Step 1: SVG 7×24 grid**

24 column × 7 row. cell 색 = HEATMAP_SCALE[bucket index]. max value 기준 normalize 후 bucket 결정 (7단계).

`'use client'` 명시. tooltip on hover (시간/요일/체류).

- [ ] **Step 2: 0건 처리**

`buckets.length === 0` → `<EmptyChart message="해당 기간 활동 없음" />`.

- [ ] **Step 3: 테스트**

input → cell 색 매핑 / 0건 empty UI

---

## Task 9: MonitoringTimeSeries (recharts LineChart)

**Files:**
- Create: `apps/web/src/components/ui/charts/MonitoringTimeSeries.tsx`
- Create: `apps/web/src/components/ui/charts/MonitoringTimeSeries.test.tsx`

- [ ] **Step 1: 컴포넌트**

`'use client'` + recharts LineChart. dataKey="durationSec" + 보조 dataKey="uniqueUsers". X축 date. 다크 테마.

빈 날 채움 — frontend fill (range 펼쳐서 0 채움).

- [ ] **Step 2: 0건 처리**

`points.length === 0` → EmptyChart.

- [ ] **Step 3: 테스트**

range fill 로직 / 0건 / 정상 렌더

---

## Task 10: MonitoringChannelPopularity (recharts BarChart)

**Files:**
- Create: `apps/web/src/components/ui/charts/MonitoringChannelPopularity.tsx`
- Create: `apps/web/src/components/ui/charts/MonitoringChannelPopularity.test.tsx`

기존 `/activity/report` 응답의 `topChannels` + type별 시간을 그대로 사용 (별도 API 없음).

- [ ] **Step 1: 컴포넌트**

`'use client'` + recharts horizontal BarChart. type별 시간 5개 row (CHAT_CHANNEL/VOICE/LOUNGE/VIDEO/DM 색상 CHART_COLORS) + topChannels top N.

- [ ] **Step 2: 0건 처리**

모든 시간 0 → EmptyChart.

- [ ] **Step 3: 테스트**

---

## Task 11: MonitoringMemberTimeline (SVG, max 30일)

**Files:**
- Create: `apps/web/src/components/ui/charts/MonitoringMemberTimeline.tsx`
- Create: `apps/web/src/components/ui/charts/MonitoringMemberTimeline.test.tsx`

- [ ] **Step 1: SVG 멤버 row + 세션 rect**

멤버 1명당 1 row (height ~24px). 각 session을 `<rect>` 막대 (x = startedAt 비율, width = duration 비율, color = type별).

세로 스크롤 — 멤버 ≥10 시. 시간축 가로 fixed (range 30일이라 충분).

`'use client'` 명시. hover tooltip (사용자/type/시간).

- [ ] **Step 2: 0건 처리**

sessions=[] → EmptyChart.

- [ ] **Step 3: range 30일 cap** — Task 7 API가 이미 거부하므로 컴포넌트는 받은 데이터 그대로 렌더만.

- [ ] **Step 4: 테스트**

---

## Task 12: ClassActivityReportTab — range cap + dashboard fetch + 4 chart wire

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab.tsx`
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/RangeSelector.tsx`

- [ ] **Step 1: RangeSelector — 31일 이상 차단**

custom range start/end pick 시 차이가 30일 초과면 disabled + 경고 메시지 "최대 30일까지 선택 가능".

- [ ] **Step 2: dashboard fetch**

기존 `/activity/report` fetch + 신규 `/activity/dashboard` fetch 병렬:

```ts
const [report, dashboard] = await Promise.all([
  fetch(`/api/v1/classes/${classId}/activity/report?start=${start}&end=${end}`).then(r => r.json()),
  fetch(`/api/v1/classes/${classId}/activity/dashboard?start=${start}&end=${end}`).then(r => r.json()),
]);
```

- [ ] **Step 3: layout**

```
[ MonitoringTimeSeries (full width) ]
[ MonitoringHeatmap (full width)    ]
[ MonitoringChannelPopularity ][ MonitoringMemberTimeline ]
[ 기존 ReportTable                    ]
```

- [ ] **Step 4: range 변경 시 동시 refetch + loading 통합 상태**

---

## Task 13: admin monitoring API

**Files:** Create `apps/web/src/app/api/v1/admin/monitoring/route.ts`

GET. globalRole=ADMIN만 (auth + role 체크 첫 줄).

응답: `MonitoringSummaryDto`.

- [ ] **Step 1: 클래스별 활성 사용자 집계**

```ts
const classRows = await prisma.$queryRaw`
  SELECT
    c.id AS "classId", c.name AS "className",
    COUNT(DISTINCT d.user_id)::int AS "activeUserCount",
    COUNT(DISTINCT CASE WHEN d.type = 'CHAT_CHANNEL' THEN d.user_id END)::int AS "chatActiveCount",
    COUNT(DISTINCT CASE WHEN d.type = 'VOICE_CHANNEL' THEN d.user_id END)::int AS "voiceActiveCount",
    COUNT(DISTINCT CASE WHEN d.type = 'LOUNGE' THEN d.user_id END)::int AS "loungeActiveCount",
    COUNT(DISTINCT CASE WHEN d.type = 'VIDEO_LECTURE' THEN d.user_id END)::int AS "videoActiveCount"
  FROM classes c
  LEFT JOIN dwell_sessions d ON d.class_id = c.id AND d.ended_at IS NULL
  GROUP BY c.id, c.name
  ORDER BY c.created_at DESC;
`;
```

- [ ] **Step 2: 전사 활성 사용자**

```ts
const totalActive = await prisma.user.count({
  where: { status: { not: 'OFFLINE' }, lastHeartbeatAt: { gt: new Date(Date.now() - 90_000) } },
});
```

- [ ] **Step 3: LiveKit 활성 룸**

```ts
import { getRoomServiceClient } from '@/lib/livekit';
const rooms = await getRoomServiceClient().listRooms();
const liveRooms = rooms.map(r => {
  const { classId, kind } = parseRoomName(r.name);
  return classId && kind ? { name: r.name, kind, classId, participantCount: r.numParticipants } : null;
}).filter(Boolean);
```

`parseRoomName`은 4a의 `apps/web/src/app/api/v1/livekit/webhook/parse-room-name.ts` 그대로 import.

기존 livekit.ts에 `getRoomServiceClient` 없으면 추가 (RoomServiceClient(url, key, secret) 패턴).

- [ ] **Step 4: 단위 테스트** (LiveKit mock, prisma mock)

---

## Task 14: /admin/monitoring 페이지

**Files:**
- Create: `apps/web/src/app/admin/monitoring/page.tsx`
- Modify: `apps/web/src/app/admin/layout.tsx` (nav 항목 — 기존 nav 있다면 일관 추가)

- [ ] **Step 1: 서버 컴포넌트 가드**

```ts
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';

export default async function MonitoringPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') redirect('/');
  return <MonitoringClient />;
}
```

- [ ] **Step 2: 클라이언트 컴포넌트 (30s polling)**

`'use client'`. setInterval 30s로 `/api/v1/admin/monitoring` fetch.

레이아웃:
- 상단: 전체 동접 카운트 + 클래스 수 (큰 숫자 카드)
- 중단: 클래스별 활성 사용자 수 → recharts BarChart (horizontal)
- 하단: LiveKit 활성 룸 리스트 (table)

- [ ] **Step 3: nav 항목 추가** (기존 `/admin/layout.tsx` 패턴 따라)

---

## Task 15: 전체 verify + bundle size 측정 + 운영 검증

- [ ] **Step 1: verify**

```bash
pnpm verify
```

- [ ] **Step 2: bundle size 측정**

```bash
pnpm --filter @campfire/web build 2>&1 | tee /tmp/web-build.log
grep -E "First Load|app/admin|/classes" /tmp/web-build.log | head -20
```

Task 1 baseline과 비교 → recharts 도입 후 First Load JS 증가 < 90KB gzipped 확인.

- [ ] **Step 3: 로컬 dev 시각화 검증**

- ClassActivityTab 카드 grid + heartbeat/dwell 실시간 갱신 (다른 탭에서 채널 전환 → 카드 즉시 반영)
- ClassActivityReportTab 4 chart 렌더 + range 변경 시 동시 refetch + 31일 이상 차단
- `/admin/monitoring` 전사 페이지 + 30s polling

- [ ] **Step 4: 운영 배포 + 검증**

- admin 로그인 → `/admin/monitoring` 접속
- 클래스 모달 "수강생 현황" — 카드 grid + 다른 사용자 채널 전환 시 실시간 카드 갱신
- "활동 리포트" — 차트 4종 표시

---

## Test Plan

| 시나리오 | 검증 | 통과 기준 |
|---|---|---|
| Heatmap KST 시간대 매핑 | API 응답 시간/요일 | UTC↔KST 변환 정확 |
| TimeSeries 빈 날 fill | frontend | range 모든 날짜 표시 |
| Popularity bar type 색상 | 컴포넌트 | CHART_COLORS 매핑 |
| Timeline session rect 좌표 | SVG | startedAt/duration 비율 정확 |
| Timeline range 31일 차단 | RangeSelector + API | 400 응답 + UI 경고 |
| 실시간 dwell:update 반영 | useDwellUpdate + useClassRoom | 다른 탭 채널 전환 → 카드 ≤2s 내 갱신 |
| DM dwell:update 무시 | useDwellUpdate | DM event 후 Map 불변 |
| 30s polling fallback | 30s setInterval | socket disconnect 상태에서도 갱신 |
| Modal close cleanup | clearInterval + socket.leave | memory leak 없음 |
| /admin/monitoring 권한 | server component redirect | 비-admin 차단 |
| Bundle size | First Load JS | recharts 도입 후 증가 < 90KB gz |
| Empty-state | EmptyChart | 0건 응답에서 차트 깨짐 없음 |

---

## Self-Review 체크리스트

- [ ] Spec §5 시각화 5종 모두 반영
- [ ] DM 정책 일관 (useDwellUpdate skip + CurrentLocationCard 미표시)
- [ ] socket.join('class:${classId}') ClassActivityTab modal open 시 호출
- [ ] modal close 시 setInterval / socket.leave cleanup
- [ ] recharts 사용 컴포넌트는 모두 `'use client'`
- [ ] Empty-state 각 차트마다 처리
- [ ] range max 30일 RangeSelector + API 양쪽 강제
- [ ] DwellSession 인덱스 (`@@index([classId, type, startedAt])` 4a 적용 — heatmap/timeseries/timeline 쿼리 매칭)
- [ ] dashboard endpoint 단일 fetch — 4개 차트 동시 loading

---

## Phase 4c Preview

- 신규 기능 도입 시 모니터링 체크리스트 CLAUDE.md / PR template 반영
- DM dwell:update 상대방 broadcast + 상대 닉네임 lookup
- 모바일 카드 grid (1열 무한 스크롤 또는 페이지네이션)
- 사용자 본인이 보는 자기 활동 리포트
- 학생 대상 활동 권유 알림 (3일 무활동 push)
