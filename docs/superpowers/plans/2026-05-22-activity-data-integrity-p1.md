# 활동 데이터 신뢰도 P1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채널 체류 시간의 단일 소스를 `DwellSession`으로 일원화하여(`ChannelDwellSession` 폐기) 리포트·멤버상세·"오늘 채널"이 같은 값을 보이게 하고, 대시보드의 동시 type 중복 합산을 제거한다.

**Architecture:** 멤버 상세 채널·"오늘 채널" 집계를 `channel_dwell_sessions` → `dwell_sessions(type IN CHAT_CHANNEL, VOICE_CHANNEL)`로 이전한다(리포트의 channelPopularity 쿼리와 동일 패턴·동일 open 처리). `ChannelDwellSession`의 write(`recordChannelEnter`)·close·cron·소비처를 모두 제거한다. 대시보드 히트맵/시계열은 동시 다중 type 중복을 제거한다.

**Tech Stack:** Next.js 15 API routes, Prisma 6 (PostgreSQL), apps/api Express+Socket.io, vitest.

> **참고 spec:** `docs/superpowers/specs/2026-05-22-activity-data-integrity.md` (RC1·D1·D5·I2). **D1 옵션 A(DwellSession 일원화) 확정됨.**
> **선행:** P0(PR #283·#284) 머지 완료 — cron cleanup·채팅 직접집계 반영됨.

---

## 사전 조사 (구현 시작 전 필독)

- [ ] `apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts:160-200` — channelPopularity / topChannels 의 dwell 채널 집계 쿼리(targetId, COALESCE(ended,NOW), channelNameMap lookup). **이 패턴을 멤버상세·오늘채널에 재사용한다.**
- [ ] `apps/web/src/app/api/v1/classes/[classId]/activity/report/members/[userId]/detail/route.ts:108-112` — 현재 `channel_dwell_sessions` + `ended_at IS NOT NULL`(닫힌 것만) 집계.
- [ ] `apps/web/src/app/api/v1/classes/[classId]/activity/members/[userId]/channels/route.ts:34-84` — 현재 `channelDwellSession.findMany` + open NOW 보간.
- [ ] `apps/api/src/socket/chat-handler.ts` — `recordChannelEnter`(channel-dwell) 호출 위치.
- [ ] `apps/api/src/socket/presence-handler.ts:133,170` — `closeAllChannelDwellSessions` 호출.
- [ ] `apps/api/src/server.ts` — `cleanupChannelDwellOrphans` startup·cron 등록 (P0에서 cron 추가됨).
- [ ] `packages/shared/src/contracts/index.ts` — `ChannelDwellDto`, `MemberChannelDwellResponseDto` (오늘채널), 멤버상세 `MemberChannelActivity`.

**open 세션 처리 통일 결정:** 모든 채널 집계는 리포트와 동일하게 `COALESCE(ended_at, NOW())` 보간을 쓴다(닫힌 것만 X). P0 cron이 orphan을 cap하므로 보간이 폭증하지 않는다. 멤버상세가 현재 "닫힌 것만"인 것을 보간 포함으로 바꿔 리포트와 일치시킨다.

---

## Task 1: 멤버 상세 채널 집계를 DwellSession 기반으로 이전

**목표:** `detail/route.ts`의 채널 dwell 쿼리를 `channel_dwell_sessions`(닫힌 것만) → `dwell_sessions`(type IN CHAT_CHANNEL/VOICE_CHANNEL, open 보간)로 교체. 리포트와 동일 소스·동일 처리.

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/activity/report/members/[userId]/detail/route.ts`

- [ ] **Step 1: 현재 채널 쿼리 확인** (line 106-130 인근, `channel_dwell_sessions` SELECT)

- [ ] **Step 2: dwell_sessions 기반으로 교체**

```sql
-- 교체 후 (targetId=channel_id, 단일 user, open 보간, CHAT+VOICE)
SELECT target_id AS channel_id,
       SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at)) * 1000)::bigint AS dwell_ms
FROM dwell_sessions
WHERE class_id = ${classId}
  AND user_id = ${userId}
  AND started_at >= ${startUtc}
  AND started_at < ${endUtc}
  AND type IN ('CHAT_CHANNEL', 'VOICE_CHANNEL')
  AND target_id IS NOT NULL
GROUP BY target_id
ORDER BY dwell_ms DESC
```

채널명 lookup은 리포트 route의 `channelNameMap` 패턴(별도 `prisma.channel.findMany`)을 동일하게 적용. `target_id`가 class 채널에 없으면 `(삭제됨)`.

- [ ] **Step 3: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

- [ ] **Step 4: 수동 확인** — 멤버 상세 화면 채널 시간이 리포트 topChannels와 같은 값인지(같은 멤버·채널).

- [ ] **Step 5: Commit**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/activity/report/members/[userId]/detail/route.ts"
git commit -m "fix(activity): 멤버상세 채널 시간을 dwell_sessions 기반으로 (리포트와 일치)"
```

---

## Task 2: "오늘 채널" 집계를 DwellSession 기반으로 이전

**목표:** `activity/members/[userId]/channels/route.ts`를 `channelDwellSession.findMany` → `dwell_sessions` 집계로 교체. open 보간 유지(이미 보간하므로 동작 동일, 소스만 변경).

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/activity/members/[userId]/channels/route.ts`
- 확인: `packages/shared/src/contracts/index.ts` (`ChannelDwellDto.channelType` — DwellSession엔 channelType 없음)

- [ ] **Step 1: 현재 구현 확인** (findMany + 수동 누적, line 34-84). `ChannelDwellDto`에 `channelType: 'TEXT'|'ANNOUNCEMENT'`가 있음 — DwellSession은 type='CHAT_CHANNEL'만 알고 채널의 TEXT/ANN 구분은 `channels` 테이블 조인 필요.

- [ ] **Step 2: dwell_sessions raw 쿼리 + 채널 메타 조인으로 교체**

오늘(KST) 범위로 `dwell_sessions`(type IN CHAT_CHANNEL, VOICE_CHANNEL — 또는 기존이 TEXT/ANN만이면 CHAT_CHANNEL만) 집계 후, `channels` 테이블에서 name·type 조인:

```ts
// 의사코드 — 실제 KST 오늘 범위·channelNameMap 패턴은 detail route 참고
const rows = await prisma.$queryRaw<Array<{ channel_id: string; dwell_ms: bigint }>>(Prisma.sql`
  SELECT target_id AS channel_id,
         SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at)) * 1000)::bigint AS dwell_ms
  FROM dwell_sessions
  WHERE class_id = ${classId} AND user_id = ${userId}
    AND type = 'CHAT_CHANNEL' AND target_id IS NOT NULL
    AND started_at >= ${todayStartUtc}
  GROUP BY target_id
`);
const channels = await prisma.channel.findMany({
  where: { id: { in: rows.map(r => r.channel_id) } },
  select: { id: true, name: true, type: true },
});
```

> **결정:** 기존 "오늘 채널"이 TEXT/ANN만 보여줬으므로 `type='CHAT_CHANNEL'`만 집계해 동작 동일 유지(VOICE 포함은 별도 제품 결정 — 이 plan 비범위). `ChannelDwellDto.channelType`은 channels.type 조인으로 채움.

- [ ] **Step 3: typecheck + 기존 테스트**

Run: `pnpm --filter @campfire/web typecheck`
관련 테스트 있으면 실행: `cd apps/web && pnpm vitest run src/app/api/v1/classes` (해당 route 테스트 경로 확인).

- [ ] **Step 4: Commit**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/activity/members/[userId]/channels/route.ts"
git commit -m "fix(activity): 오늘 채널 집계를 dwell_sessions 기반으로"
```

---

## Task 3: ChannelDwellSession write·close·cron 제거

**목표:** 더 이상 읽는 곳이 없으므로 기록도 중단. `recordChannelEnter`·`closeAllForUser` 호출과 cron·startup cleanup 제거. (모델·테이블은 Task 4에서 처리)

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts` (recordChannelEnter 호출 제거)
- Modify: `apps/api/src/socket/presence-handler.ts:133,170` (closeAllChannelDwellSessions 호출 제거)
- Modify: `apps/api/src/server.ts` (startup cleanupChannelDwellOrphans + stopChannelDwellCleanup cron 제거)

- [ ] **Step 1: chat-handler에서 channel-dwell write 제거**

`recordChannelEnter`(channel-dwell-session) 호출 라인 제거. **주의:** DwellSession(CHAT_CHANNEL) write는 그대로 유지(이게 새 단일 소스). channel-dwell import도 제거.

- [ ] **Step 2: presence-handler에서 close 호출 제거** (line 133, 170 `closeAllChannelDwellSessions(...)` + import)

- [ ] **Step 3: server.ts에서 cron·startup 제거**

P0에서 추가한 `stopChannelDwellCleanup` guardedInterval + shutdown 호출 + startup `cleanupChannelDwellOrphans()` try/catch 블록 + import 제거.

- [ ] **Step 4: typecheck**

Run: `pnpm --filter @campfire/api typecheck`
Expected: exit 0 (channel-dwell-session import가 모두 제거되어 unused 없음).

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/socket/chat-handler.ts apps/api/src/socket/presence-handler.ts apps/api/src/server.ts
git commit -m "fix(activity): ChannelDwellSession 기록·cron 제거 (dwell_sessions로 일원화)"
```

---

## Task 4: ChannelDwellSession 폐기 + 활동 세션 전체 초기화

**목표:** 사용처가 사라진 `channel-dwell-session.ts` lib·Prisma 모델을 제거하고, **과거 부정확 데이터를 전부 말소**한다 — `activity_sessions`·`dwell_sessions` truncate + `channel_dwell_sessions` drop. (owner 결정: "과거 데이터 모두 말소, 새로 쌓는 데이터만 신뢰 보장". audit_logs·messages는 보존.)

**⚠️ Review Gate — 비가역.** 마이그레이션은 모든 활동 리포트(활동시간·출석·채널체류)를 0으로 만든다. owner 승인 + 배포 순서 준수 후 적용.

**Files:**
- Delete: `apps/api/src/lib/channel-dwell-session.ts` (+ `.test.ts`)
- Modify: `prisma/schema.prisma` (`ChannelDwellSession` model + relation 제거)
- Migration: `prisma/migrations/` (truncate + drop)

- [ ] **Step 1: lib·테스트 삭제 + 잔존 import 확인**

```bash
git rm apps/api/src/lib/channel-dwell-session.ts apps/api/src/lib/channel-dwell-session.test.ts
grep -rn "channel-dwell-session\|ChannelDwellSession\|channelDwellSession" apps/ packages/ --include="*.ts" | grep -v node_modules
```
Expected: grep 결과 없음 (Task 1~3에서 모두 제거됨).

- [ ] **Step 2: Prisma 모델 제거**

`schema.prisma`에서 `model ChannelDwellSession` 블록 + `User`/`Channel`/`Class`의 `channelDwellSessions` relation 필드 제거.

- [ ] **Step 3: 마이그레이션 생성 (⚠️ Review Gate — owner 승인 후 prod)**

```bash
pnpm prisma migrate dev --name reset_activity_sessions_drop_channel_dwell --create-only
```
생성된 SQL에 truncate 추가 (drop은 자동 생성됨). 최종 형태 확인:

```sql
-- 과거 부정확 데이터 말소 (owner 결정: 새로 쌓는 데이터만 신뢰)
TRUNCATE TABLE "activity_sessions";
TRUNCATE TABLE "dwell_sessions";
DROP TABLE "channel_dwell_sessions";
```

owner 승인 전까지 prod 미적용.

- [ ] **Step 4: prisma generate + typecheck**

Run: `pnpm prisma generate && pnpm --filter @campfire/api typecheck`
Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/lib prisma/schema.prisma prisma/migrations
git commit -m "fix(activity): ChannelDwellSession 폐기 + 활동 세션 truncate (review gate)"
```

---

## Task 5: 대시보드 히트맵/시계열 동시 type 중복 제거 (D5)

**목표:** `dashboard/route.ts`의 히트맵·시계열이 동시 다중 type(음성+채팅)을 중복 합산하지 않도록. **활동 시간을 `ActivitySession`(클래스 단위 단일 세션) 기반으로 전환** — 중복 없는 wall-clock.

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/activity/dashboard/route.ts`

- [ ] **Step 1: 현재 dwell SUM 쿼리 확인** (heatmap line 89-100, timeseries 102-113 — type 무필터 dwell SUM)

- [ ] **Step 2: ActivitySession 기반으로 교체**

ActivitySession은 클래스에 머문 단일 세션이라 동시 중복이 없다. 시간대 버킷 분할은 세션을 시간 경계로 자르는 SQL이 필요 — 복잡하면 **단순화: 세션 시작 시각(started_at) 기준 버킷**으로 근사(기존 dwell도 started_at 기준 버킷이므로 동일 근사 수준):

```sql
-- heatmap (요일×시간) — ActivitySession 기반, started_at 버킷
SELECT
  EXTRACT(DOW FROM (started_at AT TIME ZONE 'Asia/Seoul'))::int AS "dayOfWeek",
  EXTRACT(HOUR FROM (started_at AT TIME ZONE 'Asia/Seoul'))::int AS "hour",
  SUM(CASE WHEN ended_at IS NULL
        THEN EXTRACT(EPOCH FROM (NOW() - started_at))
        ELSE duration_ms / 1000.0 END)::int AS "durationSec"
FROM activity_sessions
WHERE class_id = ${classId}
  AND started_at >= ${startUtc} AND started_at < ${endUtc}
GROUP BY 1, 2 ORDER BY 1, 2
```

timeseries도 동일하게 `activity_sessions`로. (DM은 ActivitySession에 없으므로 자연히 제외 — 리포트와 일관)

> **대안(plan 채택 안 함):** dwell 유지 + type 우선순위 1개만 카운트 — wall-clock 겹침 계산이 복잡해 기각.

- [ ] **Step 3: typecheck + dashboard 테스트**

Run: `pnpm --filter @campfire/web typecheck`
관련 테스트 실행.

- [ ] **Step 4: 수동 확인** — 대시보드 총 활동시간이 리포트 activityMs 합과 정합(둘 다 ActivitySession 기반).

- [ ] **Step 5: Commit**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/activity/dashboard/route.ts"
git commit -m "fix(activity): 대시보드 히트맵·시계열을 ActivitySession 기반으로 (동시 type 중복 제거)"
```

---

## Task 6: 전체 검증

- [ ] **Step 1: verify**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/api typecheck && cd apps/web && pnpm vitest run src/components/ui/charts src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab`
Expected: 모두 exit 0.

- [ ] **Step 2: 정합성 수동 확인**
  - 같은 멤버·채널의 체류 시간이 리포트 topChannels·멤버상세·오늘채널에서 동일.
  - 대시보드 총 활동시간 ≈ 리포트 activityMs 합.
  - `grep -rn "ChannelDwell"` 결과 없음.

---

## ⚠️ 배포 순서 (반드시 준수)

마이그레이션(truncate+drop)이 코드보다 먼저 적용되면 런타임 에러·데이터 불일치가 난다.

1. **코드 먼저 머지·배포** — Task 1~5의 읽기 소스 변경(dwell 기반) + channel_dwell write/cron 제거가 운영에 올라간 상태.
2. **검증** — 새 코드가 dwell_sessions만 읽고 channel_dwell를 안 건드리는지 운영에서 확인.
3. **마이그레이션 적용** (Task 4) — owner 승인 후 truncate + drop. 이 시점부터 모든 활동 리포트가 0에서 새로 누적.

> 코드 배포 ↔ 마이그레이션 사이에는 활동 데이터가 잠시 기존(부정확)값으로 보이지만, 마이그레이션 적용 즉시 0부터 정상 누적된다. 강사에게 "이 일시 이후 데이터부터 정확" 안내 권장.

## I2 (topChannels 전수 정합) — 처리 방침

`topChannels`(멤버별 top3)는 멤버 표·CSV의 "그 멤버가 가장 오래 머문 채널 3개" 용도로 **의미가 맞다**(전체 합이 아님). P1에서 멤버상세를 dwell 기반·open 보간으로 통일(Task 1)하면 topChannels와 멤버상세가 같은 소스가 되어 정합. 별도 작업 불필요 — Task 1로 해소됨.

## 후속 (P2 plan)

D4 단위 ms 표준화 / I3 batch join idempotency / I5 video 이중 소스 / D6 attendance dead path / I7 멀티탭 refCount.

## Self-Review 체크
- D1(채널 단일소스) → Task 1·2·3·4 ✅
- D5(대시보드 중복) → Task 5 ✅
- I2(topChannels) → Task 1로 해소, 방침 명시 ✅
- Review Gate: Task 4 마이그레이션(DROP TABLE) owner 승인 명시 ✅
- open 보간 통일 결정(닫힌것만 → 보간, P0 cron이 cap) 명시 ✅
- 타입 일관성: dwell 채널 쿼리 패턴(targetId, COALESCE, channelNameMap)이 Task 1·2에서 동일 ✅
