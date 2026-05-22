# 활동 데이터 신뢰도 P2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** P0·P1으로 신뢰도 핵심을 잡은 뒤, 남은 방어·정리 항목 중 가치가 명확한 3건(batch idempotency / video 이중소스 일원화 / attendance dead path 제거)을 처리한다.

**Architecture:** (I3) batch join이 idempotency 없이 dwell row를 직접 create하던 것을 기존 활성 row 확인 후 skip하도록. (I5) 미사용 `videoLectureDurationSec`를 제거하고 video 시간을 audit_logs 기반 `videoMs` 단일 소스로. (D6) write 호출이 없는 `attendance` route·모델·테이블 제거.

**Tech Stack:** apps/api Socket.io, Next.js API routes, Prisma 6, vitest.

> **참고 spec:** `docs/superpowers/specs/2026-05-22-activity-data-integrity.md` (I3·I5·D6).
> **선행:** P0(#283·284), P1(#288) 머지·배포 완료.

## 범위 결정 (P2 항목 분류)

| 항목 | 처리 | 사유 |
|------|------|------|
| I3 batch idempotency | ✅ 이 plan | 명확한 버그(중복 dwell 세션), 작은 fix |
| I5 video 이중소스 | ✅ 이 plan | 미사용 필드 제거로 단일화, 저위험 |
| D6 attendance dead path | ✅ 이 plan | write 호출 0건 확인, 정리 가치 (DROP TABLE = Review Gate) |
| **I7 멀티탭 refCount** | ⏸ 보류 | "1 클래스만 active"는 의도된 설계(주석 명시), 멀티탭 다른클래스 동시는 드문 시나리오, in-memory state 변경 위험 대비 가치 낮음 |
| **D4 단위 ms 표준화** | ⏸ 보류 | 다수 DTO·차트 광범위 변경 + 회귀 위험, 가치는 간접(휴먼에러 예방). 필요 시 별도 spec |

---

## Task 1: batch join dwell 세션 idempotency

**목표:** `chat:channels:join-batch`가 이미 열린 (user, type, targetId) dwell 세션이 있으면 중복 create하지 않도록. (I3)

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts` (batch dwell create 블록, ~line 168-186)

- [ ] **Step 1: 현재 batch create 확인** — `joinedForDwell.map(ch => prisma.dwellSession.create(...))` + `$transaction(ops)`. idempotency 없음.

- [ ] **Step 2: 기존 활성 row 조회 후 신규만 create**

create 직전에 해당 채널들의 열린 dwell을 한 번에 조회하고, 이미 열린 (type, targetId)는 제외:

```ts
// joinedForDwell 중 이미 열린 dwell이 없는 것만 create
const existing = await prisma.dwellSession.findMany({
  where: {
    userId: socket.user.id,
    endedAt: null,
    targetId: { in: joinedForDwell.map((c) => c.id) },
  },
  select: { targetId: true, type: true },
});
const openKeys = new Set(existing.map((e) => `${e.type}:${e.targetId}`));
const toCreate = joinedForDwell.filter(
  (ch) => !openKeys.has(`${ch.type === 'DM' ? 'DM' : 'CHAT_CHANNEL'}:${ch.id}`),
);
const ops = toCreate.map((ch) => prisma.dwellSession.create({ /* 기존과 동일 */ }));
```

이후 `$transaction(ops)`, broadcast는 `toCreate`(또는 전체 joinedForDwell — broadcast는 멱등하므로 무해) 기준. 주석의 "idempotency 검사 생략" 문구 제거.

- [ ] **Step 3: typecheck**

Run: `pnpm --filter @campfire/api typecheck`
Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/socket/chat-handler.ts
git commit -m "fix(activity): batch join dwell 세션 idempotency (중복 orphan 방지)"
```

---

## Task 2: video 시간 단일 소스화 (videoLectureDurationSec 제거)

**목표:** 리포트가 video 시간을 audit_logs 기반 `videoMs` 하나로만 제공. 미사용·cap 불일치 필드 `videoLectureDurationSec`(dwell VIDEO_LECTURE 8h cap) 제거. (I5)

> VIDEO_LECTURE dwell **기록 자체는 유지**(currentLocation 등 활용). 리포트 집계 필드만 제거.

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts` (dwellByUser videoLectureSec + 응답 필드)
- Modify: `packages/shared/src/contracts/index.ts` (`ActivityReportMemberDto.videoLectureDurationSec` 제거)
- 확인: `MonitoringChannelPopularity.tsx` (buildTypeRows는 이미 `videoMs` 사용 — 변경 불필요)

- [ ] **Step 1: 사용처 확인**

```bash
grep -rn "videoLectureDurationSec" apps packages --include="*.ts" --include="*.tsx" | grep -v node_modules
```
buildTypeRows가 안 쓰는지(videoMs 사용) 재확인. 테스트 mock에 있으면 같이 제거.

- [ ] **Step 2: route에서 제거** — `PerTypeDurations.videoLectureSec`, dwell 누적의 `VIDEO_LECTURE` 분기, member 응답의 `videoLectureDurationSec`.

- [ ] **Step 3: contracts에서 필드 제거**

- [ ] **Step 4: 테스트 mock 정리** (`MonitoringChannelPopularity.test.tsx`, `_lib.test.ts`에 있으면)

- [ ] **Step 5: typecheck + 테스트**

Run: `pnpm --filter @campfire/web typecheck && cd apps/web && pnpm vitest run src/components/ui/charts src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src/contracts/index.ts "apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts" apps/web/src/components/ui/charts/MonitoringChannelPopularity.test.tsx apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab/_lib.test.ts
git commit -m "fix(activity-report): video 시간 audit_logs 단일소스화 (미사용 videoLectureDurationSec 제거)"
```

---

## Task 3: attendance dead path 제거

**목표:** write 호출(클라이언트)이 없는 `attendance` route·`Attendance` 모델·테이블 제거. 출석은 `activity_sessions`에서 derive(이미 구현). (D6)

**⚠️ Review Gate** — `DROP TABLE attendance` 마이그레이션. owner 승인 후 prod.

**Files:**
- 사전조사: `apps/web/src/app/api/v1/classes/[classId]/lecture-attendance/route.ts` — Attendance 모델을 쓰는지, 별도 용도인지 **반드시 확인** (lecture-attendance는 화상강의 출석으로 별개일 수 있음 → 그렇다면 제거 대상에서 제외).
- Delete: `apps/web/src/app/api/v1/attendance/join/route.ts`, `.../attendance/leave/route.ts`
- 확인 후 Delete: `apps/web/src/app/api/v1/classes/[classId]/attendance/route.ts`, `apps/admin/.../attendance/route.ts`
- Modify: `prisma/schema.prisma` (`Attendance` 모델 + relation 제거, lecture-attendance가 쓰지 않을 때만)
- Migration: DROP TABLE attendance

- [ ] **Step 1: lecture-attendance·admin attendance 용도 확인**

```bash
grep -n "prisma.attendance\|Attendance" "apps/web/src/app/api/v1/classes/[classId]/lecture-attendance/route.ts" "apps/admin/src/app/api/v1/admin/classes/[classId]/attendance/route.ts"
```
`prisma.attendance`를 read/write하면 Attendance 모델에 의존 → 그 route도 같이 정리하거나, 모델 유지 결정. **lecture-attendance가 활성 기능이면 D6 범위를 join/leave route 제거로 축소.**

- [ ] **Step 2: 사용처 없는 route 삭제**

```bash
git rm "apps/web/src/app/api/v1/attendance/join/route.ts" "apps/web/src/app/api/v1/attendance/leave/route.ts"
```
(나머지는 Step 1 결과에 따라.)

- [ ] **Step 3: 모델·마이그레이션 (Attendance를 아무도 안 쓸 때만)**

`schema.prisma`에서 `Attendance` 모델 + User/Class relation 제거. 마이그레이션:
```sql
DROP TABLE "attendance";
```

- [ ] **Step 4: prisma generate + typecheck**

Run: `pnpm prisma generate && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/api typecheck`
Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add -A apps prisma
git commit -m "fix(activity): attendance dead path 제거 (출석은 activity_sessions derive)"
```

---

## Task 4: 전체 검증

- [ ] **Step 1**: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/api typecheck && cd apps/web && pnpm vitest run src/components/ui/charts src/components/ui/ClassSettingsModal/tabs/ClassActivityReportTab` → 모두 exit 0.
- [ ] **Step 2**: `grep -rn "videoLectureDurationSec\|attendance/join" apps packages --include="*.ts" --include="*.tsx" | grep -v node_modules` → 잔존 없음(제거 대상 한정).

## 보류 항목 (별도 검토)
- **I7 멀티탭 refCount**: activity-session이 다른 클래스 진입 시 refCount 무시 close. 멀티탭 다른클래스 동시 시 체류 끊김. 의도된 단일-active 설계라 변경 시 in-memory state 재설계 필요 — 실제 사용 패턴(멀티탭 다른클래스 동시)이 빈번한지 데이터로 확인 후 결정.
- **D4 단위 ms 표준화**: 응답 단위(ms/sec) 통일. 다수 DTO·차트 변경 + 회귀 위험. 별도 spec으로 다룰 가치.

## Self-Review 체크
- I3 → Task 1 ✅ / I5 → Task 2 ✅ / D6 → Task 3 (lecture-attendance 확인 분기 포함) ✅
- Review Gate: Task 3 DROP TABLE attendance ✅
- I7·D4 보류 사유 명시 ✅
- 타입 일관성: videoLectureDurationSec 제거가 route·contracts·test에서 동일 ✅
