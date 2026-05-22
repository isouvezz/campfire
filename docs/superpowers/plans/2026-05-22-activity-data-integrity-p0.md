# 활동 데이터 신뢰도 P0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 미종료 세션 누적으로 인한 활동시간·출석 과대 집계를 차단하고, 채팅 채널 시간을 출처 일관된 직접 집계로 바꿔 활동 리포트의 즉각적 신뢰도를 회복한다.

**Architecture:** (1) `ActivitySession`·`ChannelDwellSession`에 `DwellSession`과 동일한 주기 cron cleanup을 추가해 orphan 세션을 cap한다. (2) 활동 리포트 API가 `dwell_sessions(type='CHAT_CHANNEL')` 합을 `chatChannelDurationSec`로 직접 반환하고, 프론트 `buildTypeRows`는 역산을 버리고 이 값을 그대로 쓴다.

**Tech Stack:** Next.js 15 API routes, Prisma 6 (PostgreSQL), apps/api Express+Socket.io, vitest. cron은 apps/api `server.ts`의 기존 등록 패턴(`node-cron` 또는 setInterval — 기존 코드 확인 후 동일 패턴).

> **참고 spec:** `docs/superpowers/specs/2026-05-22-activity-data-integrity.md` (근본 원인 RC1~RC3, 결정 D2·D3).
> **이 plan은 P0만 다룬다.** P1(채널 체류 단일 소스화 D1, 대시보드 중복 제거 D5), P2(단위 표준화·idempotency·dead path)는 별도 후속 plan으로 작성 — 마지막 "후속 작업" 절 참조.

---

## 사전 조사 (구현 시작 전 반드시 수행)

P0 task는 기존 cleanup·cron 패턴을 그대로 따른다. 구현자는 먼저 아래를 읽어 정확한 패턴·시그니처를 확인할 것:

- [ ] `apps/api/src/lib/dwell-session.ts`의 `cleanupOrphans()` 구현 (cap 계산 방식, metaJson 병합, 반환값).
- [ ] `apps/api/src/server.ts`에서 dwell `cleanupOrphans`를 등록하는 부분 (startup 호출 + 5분 주기 등록 방식 — `setInterval` vs cron 라이브러리, 정확한 코드).
- [ ] `apps/api/src/lib/activity-session.ts`의 `cleanupOrphans()` 존재 여부와 cap 로직 (startup에서만 호출되는지).
- [ ] `apps/api/src/lib/channel-dwell-session.ts`의 `cleanupOrphans()` 존재 여부.
- [ ] `apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts`의 dwell type 집계 부분(`dwellByUser`에 `chatChannelSec`를 누적하지만 응답에 안 싣는 현 상태) 및 member 응답 객체.
- [ ] `packages/shared/src/contracts/index.ts`의 `ActivityReportMemberDto`.
- [ ] `apps/web/src/components/ui/charts/MonitoringChannelPopularity.tsx`의 `buildTypeRows` (현재 `mChat = mTotal - mVoice - mLounge - mVideo` 역산).

---

## Task 1: ActivitySession·ChannelDwellSession 주기 cron cleanup 등록

**목표:** `ActivitySession.cleanupOrphans()`·`ChannelDwellSession.cleanupOrphans()`가 startup 1회뿐 아니라 주기적으로(5분) 실행되도록 한다. (RC2/D2)

**현 상태 (검증 완료, `server.ts:207-235`):** 세 cleanup이 startup에서 1회 호출(`:209,216,223`)되고, 주기 cron(`guardedInterval`)은 **dwell만** 등록(`:233-235`). ActivitySession·ChannelDwellSession은 주기 cron이 없어 재시작 전까지 orphan 누적.

**두 cleanup이 모두 이미 존재**한다 (`activity-session.ts:150`, `channel-dwell-session.ts:129`, 둘 다 `Promise<void>` 반환). 새 함수 작성 불필요 — server.ts에 주기 등록만 추가.

**Files:**
- Modify: `apps/api/src/server.ts`

- [ ] **Step 1: 기존 dwell 주기 등록 + shutdown 패턴 확인**

`server.ts:233-235`의 dwell cron과 `:237-245`의 shutdown(stop 함수 호출)을 확인. 패턴:

```ts
const stopDwellCleanup = guardedInterval('dwell-cleanup', 5 * 60_000, async () => {
  await cleanupDwellOrphans();
});
// shutdown 내부에서 stopDwellCleanup();
```

`cleanupActivityOrphans`·`cleanupChannelDwellOrphans`는 이미 `server.ts:23-24`에 import되어 있음(startup 호출용). 추가 import 불필요.

- [ ] **Step 2: 두 cleanup의 주기 cron 등록 추가**

`stopDwellCleanup` 등록 바로 다음에 추가:

```ts
const stopActivityCleanup = guardedInterval('activity-cleanup', 5 * 60_000, async () => {
  await cleanupActivityOrphans();
});
const stopChannelDwellCleanup = guardedInterval('channel-dwell-cleanup', 5 * 60_000, async () => {
  await cleanupChannelDwellOrphans();
});
```

- [ ] **Step 3: shutdown에 stop 함수 등록**

`shutdown` 함수 내부의 `stopDwellCleanup();` 옆에 추가:

```ts
    stopHeartbeatSweep();
    stopDwellCleanup();
    stopActivityCleanup();        // 추가
    stopChannelDwellCleanup();    // 추가
```

- [ ] **Step 4: 빌드·기동 확인**

Run: `pnpm --filter @campfire/api typecheck`
Expected: exit 0.

수동: `pnpm dev` 기동 후 로그. orphan 있으면 `[activity-session] cleanupOrphans ...` / `[channel-dwell-session] cleanupOrphans ...`가 startup 외에 5분마다도 찍힘.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/server.ts
git commit -m "fix(activity): ActivitySession·ChannelDwellSession orphan cleanup을 주기 cron으로"
```

> **P1 참고:** ChannelDwellSession은 P1에서 폐기 예정. 폐기 시 `stopChannelDwellCleanup` 등록도 함께 제거. 폐기 전까지 orphan 누적 방어를 위해 P0에 포함(guardedInterval 한 줄이라 비용 낮음).

---

## Task 2: 리포트 API가 채팅 채널 시간을 직접 반환

**목표:** `dwell_sessions(type='CHAT_CHANNEL')` 합을 `chatChannelDurationSec`(초)로 member 응답에 추가. (RC3/D3) — 이미 `dwellByUser`에 `chatChannelSec`가 누적되므로 응답에 싣기만 하면 된다.

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts`
- Modify: `packages/shared/src/contracts/index.ts` (`ActivityReportMemberDto`)

- [ ] **Step 1: contracts에 필드 추가**

`ActivityReportMemberDto`에 추가:

```ts
  /** 기간 내 CHAT_CHANNEL dwell 누적 시간 (초). dwell 직접 집계 (역산 아님). */
  chatChannelDurationSec: number;
```

- [ ] **Step 2: member 응답에 chatChannelSec 싣기**

route.ts의 member 객체 생성부에 추가 (이미 `dwell?.chatChannelSec` 누적값 존재):

```ts
      loungeDurationSec: dwell?.loungeSec ?? 0,
      voiceDurationSec: dwell?.voiceSec ?? 0,
      videoLectureDurationSec: dwell?.videoLectureSec ?? 0,
      chatChannelDurationSec: dwell?.chatChannelSec ?? 0,   // 추가
```

- [ ] **Step 3: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 기존 `ActivityReportMemberDto` mock을 만드는 테스트들이 새 필수 필드 누락으로 FAIL → Step 4에서 mock 보강.

- [ ] **Step 4: 테스트 mock 보강**

`MonitoringChannelPopularity.test.tsx`의 `makeMember`와 `ClassActivityReportTab/_lib.test.ts`의 baseReport mock에 `chatChannelDurationSec: 0` 추가.

- [ ] **Step 5: typecheck 통과 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src/contracts/index.ts "apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts" apps/web/src/components/ui/charts/MonitoringChannelPopularity.test.tsx apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.test.ts
git commit -m "feat(activity-report): expose chatChannelDurationSec (dwell 직접 집계)"
```

---

## Task 3: buildTypeRows가 역산 대신 직접값 사용

**목표:** `buildTypeRows`의 채팅 시간 역산(`mTotal − voice − lounge − video`)을 제거하고 `chatChannelDurationSec`를 직접 사용. (RC3/D3)

**Files:**
- Modify: `apps/web/src/components/ui/charts/MonitoringChannelPopularity.tsx`
- Test: `apps/web/src/components/ui/charts/MonitoringChannelPopularity.test.tsx`

- [ ] **Step 1: 실패하는 테스트 작성**

`buildTypeRows` describe에 추가 — 직접값을 쓰는지 검증(역산이면 activityMs에 좌우되지만 직접값이면 chatChannelDurationSec만 반영):

```ts
it('uses chatChannelDurationSec directly (not derived from activityMs)', () => {
  // activityMs가 0이어도 chatChannelDurationSec가 있으면 CHAT 막대가 그 값이어야 함
  const members = [
    makeMember({
      userId: 'a',
      activityMs: 0,
      chatChannelDurationSec: 5 * MIN_SEC, // 5분
    }),
  ];
  const rows = buildTypeRows(members);
  expect(rows.find((r) => r.type === 'CHAT_CHANNEL')?.durationMin).toBe(5);
});
```

> `makeMember`에 `chatChannelDurationSec` 지원 추가 (Task 2 Step 4에서 mock에 0 기본값 추가됨 — partial 허용 확인).

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web vitest run src/components/ui/charts/MonitoringChannelPopularity.test.tsx`
Expected: FAIL — 현재 역산은 activityMs=0이면 chat=0이라 5 != 0.

- [ ] **Step 3: 역산 제거, 직접값 사용**

`buildTypeRows` 본문 교체:

```ts
export function buildTypeRows(members: ActivityReportMemberDto[]): TypeRow[] {
  let chatSec = 0;
  let voiceSec = 0;
  let loungeSec = 0;
  let videoSec = 0;

  for (const m of members) {
    chatSec += m.chatChannelDurationSec ?? 0;   // 직접 집계 (역산 제거)
    voiceSec += m.voiceDurationSec ?? 0;
    loungeSec += m.loungeDurationSec ?? 0;
    videoSec += (m.videoMs ?? 0) / 1000;
  }

  const secByType: Record<Exclude<DwellType, 'DM'>, number> = {
    CHAT_CHANNEL: chatSec,
    VOICE_CHANNEL: voiceSec,
    LOUNGE: loungeSec,
    VIDEO_LECTURE: videoSec,
  };

  return TYPE_ORDER.map(({ type, label }) => ({
    type,
    label,
    durationMin: Math.round(secByType[type] / SEC_PER_MIN),
    fill: CHART_COLORS[type],
  }));
}
```

> 기존 "clamps CHAT_CHANNEL to 0 when activityMs < sum of others" 테스트는 역산 전제이므로 제거하거나, chatChannelDurationSec 기반 의미로 재작성(음수 입력 없음 → 단순 합).

- [ ] **Step 4: 테스트 갱신 + 통과 확인**

기존 역산 전제 테스트("sums per-type seconds ...", "clamps ...")를 직접값 전제로 수정. activityMs 대신 chatChannelDurationSec를 입력으로.

Run: `pnpm --filter @campfire/web vitest run src/components/ui/charts/MonitoringChannelPopularity.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/ui/charts/MonitoringChannelPopularity.tsx apps/web/src/components/ui/charts/MonitoringChannelPopularity.test.tsx
git commit -m "fix(activity-report): 채팅 시간 역산 제거 → chatChannelDurationSec 직접 사용"
```

---

## Task 4: 전체 검증

- [ ] **Step 1: 전체 verify**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/api typecheck && pnpm --filter @campfire/web vitest run src/components/ui/charts src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab`
Expected: 모두 exit 0.

- [ ] **Step 2: dev 수동 확인**

활동 리포트 화면에서 "활동 종류" 채팅 막대가 0으로 잘리지 않고 채널 체류 dwell과 일치하는지. (음수 clamp 사라짐)

---

## 후속 작업 (별도 plan)

이 plan은 P0(즉효성)만 다룬다. spec의 나머지는 다음 plan으로:

- **P1 plan** — `2026-05-2X-activity-data-integrity-p1.md`
  - D1: 채널 체류 단일 소스화 (멤버상세·"오늘 채널"을 `DwellSession` 기반으로 이전, `ChannelDwellSession` 기록·조회 제거). ← 가장 큰 변경, 마이그레이션·소비처 다수.
  - D5: 대시보드 히트맵/시계열 동시 type 중복 제거.
  - I2: topChannels 전수 정합.
- **P2 plan** — `2026-05-2X-activity-data-integrity-p2.md`
  - D4 단위 ms 표준화 / I3 batch join idempotency / I5 video 이중 소스 / D6 attendance dead path / I7 멀티탭 refCount.

## Self-Review 체크

- RC2/D2 (cleanup) → Task 1·2 ✅
- RC3/D3 (직접 집계) → Task 3·4 ✅
- RC1/D1 (단일 소스) → P1로 분리 (의존성·범위 큼) ✅ 명시
- 단위: chatChannelDurationSec는 초(sec) — 기존 voiceDurationSec와 동일 단위로 일관 (D4 ms 표준화는 P2). ✅
- 타입 일관성: `chatChannelDurationSec` 이름이 contracts·route·buildTypeRows·테스트에서 동일. ✅
