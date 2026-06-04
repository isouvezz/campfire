# 신규 입장자 unread 기준선 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 읽음 기록이 없을 때 unread 기준선을 "접근 시작 시각(lastReadAt ?? channelMember.createdAt ?? enrolledAt)"으로 잡아, 신규 입장자가 모든 채널이 안읽음으로 뜨던 문제를 해결한다.

**Architecture:** 순수 함수 `resolveUnreadSince`로 기준선 결정을 단일화하고, 두 unread 라우트(`classes/[classId]/unread`, 전역 `unread`)가 read-state·channelMember·enrolledAt를 모아 이 함수로 since를 구해 `message.createdAt > since`만 카운트한다. since=null(DM 등)이면 기존대로 전체 카운트.

**Tech Stack:** Next.js App Router API routes, Prisma, vitest.

---

## 사실/앵커 (확인됨)

- `classes/[classId]/unread/route.ts`: `enrollment = prisma.enrollment.findUnique({where})` (select 없음 → `enrolledAt` 포함). 카운트부 line 63-78(`lastReadAt ? gt : 전체`).
- `unread/route.ts`(전역): `enrollments = findMany({select:{classId,role}})`(line 17-20, **enrolledAt 없음 → 추가 필요**). 후보 채널 select에 `classId` 포함(line 27). 카운트부 line 64-89(msgWhere + 멘션 notification.message 필터, 둘 다 `lastReadAt ? gt : 전체`). DM은 `dmIdSet`로 구분.
- Prisma: `Enrollment.enrolledAt`(default now), `ChannelMember{channelId,userId,createdAt}`(@@unique([channelId,userId])).
- vitest: node 환경 OK(순수 함수). 기존 패턴 `apps/web/src/.../*.test.ts` colocated.

---

## File Structure

- **Create** `apps/web/src/lib/unread-baseline.ts` — 순수 함수 `resolveUnreadSince`.
- **Create** `apps/web/src/lib/__tests__/unread-baseline.test.ts` — 단위테스트.
- **Modify** `apps/web/src/app/api/v1/classes/[classId]/unread/route.ts` — channelMember 배치 조회 + 기준선 적용.
- **Modify** `apps/web/src/app/api/v1/unread/route.ts` — enrolledAt/classId/channelMember 맵 + 기준선 적용(메시지+멘션).

---

## Task 1: 순수 함수 `resolveUnreadSince` + 테스트

**Files:**
- Create: `apps/web/src/lib/unread-baseline.ts`
- Test: `apps/web/src/lib/__tests__/unread-baseline.test.ts`

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/lib/__tests__/unread-baseline.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { resolveUnreadSince } from '../unread-baseline';

const A = new Date('2026-01-01T00:00:00Z'); // lastReadAt
const B = new Date('2026-02-01T00:00:00Z'); // channelMemberCreatedAt
const C = new Date('2026-03-01T00:00:00Z'); // enrolledAt

describe('resolveUnreadSince', () => {
  it('lastReadAt이 있으면 항상 그것(다른 값 무시)', () => {
    expect(resolveUnreadSince({ lastReadAt: A, channelMemberCreatedAt: B, enrolledAt: C })).toBe(A);
  });
  it('lastReadAt 없고 channelMemberCreatedAt 있으면 그것', () => {
    expect(resolveUnreadSince({ channelMemberCreatedAt: B, enrolledAt: C })).toBe(B);
  });
  it('lastReadAt·channelMember 없고 enrolledAt 있으면 enrolledAt', () => {
    expect(resolveUnreadSince({ enrolledAt: C })).toBe(C);
  });
  it('전부 없으면 null(DM 등 → 전체 카운트)', () => {
    expect(resolveUnreadSince({})).toBeNull();
  });
  it('null/undefined 혼재도 안전하게 다음 우선순위로', () => {
    expect(resolveUnreadSince({ lastReadAt: null, channelMemberCreatedAt: undefined, enrolledAt: C })).toBe(C);
    expect(resolveUnreadSince({ lastReadAt: null, channelMemberCreatedAt: null, enrolledAt: null })).toBeNull();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/lib/__tests__/unread-baseline.test.ts`
Expected: FAIL — `Cannot find module '../unread-baseline'`.

- [ ] **Step 3: 구현**

`apps/web/src/lib/unread-baseline.ts`:
```ts
// unread 기준선 결정 — 읽음 기록이 없을 때 "그 사용자가 그 채널을 볼 수 있게 된 시각"을 기준으로
// 그 이후 메시지만 안읽음으로 카운트하기 위함. 신규 입장자가 과거 전체를 안읽음으로 보던 문제 해결.
// 우선순위: 실제 읽은 시각 > 비공개 채널 직접 추가 시각 > 클래스 입장 시각 > 없음(null=전체 카운트).
export function resolveUnreadSince(input: {
  lastReadAt?: Date | null;
  channelMemberCreatedAt?: Date | null;
  enrolledAt?: Date | null;
}): Date | null {
  return input.lastReadAt ?? input.channelMemberCreatedAt ?? input.enrolledAt ?? null;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/lib/__tests__/unread-baseline.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: 커밋**
```bash
git add apps/web/src/lib/unread-baseline.ts apps/web/src/lib/__tests__/unread-baseline.test.ts
env -u NODE_OPTIONS git commit -m "feat(web): unread 기준선 순수 함수 + 테스트" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 2: `classes/[classId]/unread` 라우트 기준선 적용

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/unread/route.ts`

현재(요지): `enrollment` 조회(전체 필드) → 접근 가능 채널 수집 → DM 수집 → `channelReadState.findMany` → `readMap` → 채널별 `lastReadAt ? message.count(gt) : message.count(전체)`.

- [ ] **Step 1: import 추가**

파일 상단에 추가:
```ts
import { resolveUnreadSince } from '@/lib/unread-baseline';
```

- [ ] **Step 2: 사용자 ChannelMember 시각 맵 조회**

`readStates`/`readMap` 생성 직후(채널별 카운트 `Promise.all` 직전)에 추가:
```ts
  // 비공개 채널 직접 멤버로 추가된 시각 — 읽음 기록이 없을 때 기준선 후보.
  const memberRows = await prisma.channelMember.findMany({
    where: { userId: session.user.id, channelId: { in: channelIds } },
    select: { channelId: true, createdAt: true },
  });
  const memberMap = new Map(memberRows.map((m) => [m.channelId, m.createdAt]));
```

- [ ] **Step 3: 카운트 로직을 기준선 기반으로 교체**

기존 `unreadCounts` 계산부(채널별 `if (lastReadAt) ... else ...`)를 아래로 교체:
```ts
  const unreadCounts = await Promise.all(
    channelIds.map(async (channelId) => {
      const since = resolveUnreadSince({
        lastReadAt: readMap.get(channelId) ?? null,
        channelMemberCreatedAt: memberMap.get(channelId) ?? null,
        enrolledAt: enrollment?.enrolledAt ?? null,
      });
      const count = await prisma.message.count({
        where: since
          ? { channelId, deletedAt: null, createdAt: { gt: since } }
          : { channelId, deletedAt: null },
      });
      return { channelId, unreadCount: count };
    }),
  );
```
(주의: `enrollment`은 이 라우트가 이미 `findUnique`로 조회한 변수 — `enrolledAt` 필드 포함. ADMIN은 enrollment=null이면 enrolledAt 없음 → DM/공개 since=null → 전체(현행 유지).)

- [ ] **Step 4: 타입체크 + 빌드 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS. (`enrollment.enrolledAt`이 Prisma 타입에 존재; `memberMap` Date 타입.)

- [ ] **Step 5: 커밋**
```bash
git add "apps/web/src/app/api/v1/classes/[classId]/unread/route.ts"
env -u NODE_OPTIONS git commit -m "fix(web): 클래스 unread를 입장/접근 시각 기준으로 — 신규 입장자 전체 안읽음 해소" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: 전역 `unread` 라우트 기준선 적용 (메시지 + 멘션)

**Files:**
- Modify: `apps/web/src/app/api/v1/unread/route.ts`

현재(요지): `enrollments = findMany({select:{classId,role}})` → 클래스별 채널 수집(`classId` 보유) → DM 수집(`dmIdSet`) → `channelReadState` → 채널별 `lastReadAt ? gt : 전체`로 msgCount + (비DM) 멘션 notification.count.

- [ ] **Step 1: import 추가**
```ts
import { resolveUnreadSince } from '@/lib/unread-baseline';
```

- [ ] **Step 2: enrollments select에 enrolledAt 추가 + classId→enrolledAt 맵**

`const enrollments = await prisma.enrollment.findMany({ where: { userId }, select: { classId: true, role: true } });`를:
```ts
  const enrollments = await prisma.enrollment.findMany({
    where: { userId },
    select: { classId: true, role: true, enrolledAt: true },
  });
  const enrolledAtByClass = new Map(enrollments.map((e) => [e.classId, e.enrolledAt]));
```

- [ ] **Step 3: 채널→classId 맵 구축**

후보 채널 루프(`for (const e of enrollments) { ... for (const ch of candidates) { if (allowed) channelIds.push(ch.id); } }`)에서 channelId→classId를 같이 기록. 루프 위에 `const classIdByChannel = new Map<string, string>();` 선언하고, `if (allowed) { channelIds.push(ch.id); classIdByChannel.set(ch.id, ch.classId); }`로 변경.

- [ ] **Step 4: ChannelMember 시각 맵 조회**

`readStates`/`readMap` 생성 직후(채널별 `Promise.all` 직전)에 추가:
```ts
  const memberRows = await prisma.channelMember.findMany({
    where: { userId, channelId: { in: uniqueIds } },
    select: { channelId: true, createdAt: true },
  });
  const memberMap = new Map(memberRows.map((m) => [m.channelId, m.createdAt]));
```

- [ ] **Step 5: 채널별 since 적용(메시지 + 멘션 동일 since)**

`uniqueIds.map(async (channelId) => { ... })` 본문을 아래로 교체:
```ts
    uniqueIds.map(async (channelId) => {
      const classId = classIdByChannel.get(channelId);
      const since = resolveUnreadSince({
        lastReadAt: readMap.get(channelId) ?? null,
        channelMemberCreatedAt: memberMap.get(channelId) ?? null,
        enrolledAt: classId ? (enrolledAtByClass.get(classId) ?? null) : null,
      });
      const msgWhere = since
        ? { channelId, deletedAt: null, createdAt: { gt: since } }
        : { channelId, deletedAt: null };
      const msgCount = await prisma.message.count({ where: msgWhere });
      const hasUnread = msgCount > 0;

      if (dmIdSet.has(channelId)) {
        return { channelId, hasUnread, mentionCount: msgCount };
      }

      const mentionCount = await prisma.notification.count({
        where: {
          userId,
          channelId,
          type: { in: ['GROUP_MENTION', 'USER_MENTION'] },
          message: since
            ? { deletedAt: null, createdAt: { gt: since } }
            : { deletedAt: null },
        },
      });
      return { channelId, hasUnread, mentionCount };
    }),
```

- [ ] **Step 6: 타입체크 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 7: 커밋**
```bash
git add apps/web/src/app/api/v1/unread/route.ts
env -u NODE_OPTIONS git commit -m "fix(web): 전역 unread를 입장/접근 시각 기준으로(메시지+멘션) — 신규 입장자 안읽음 해소" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: 검증

**Files:** (없음)

- [ ] **Step 1: 전체 typecheck/lint/test/build**

Run(모두 통과 기대):
- `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
- `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/lib/__tests__/unread-baseline.test.ts`
- `env -u NODE_OPTIONS pnpm --filter @campfire/web lint`
- `env -u NODE_OPTIONS pnpm --filter @campfire/web build`

- [ ] **Step 2: 수동/운영 QA 항목**

1. 신규 유저로 클래스 입장 → 사이드바 채널 안읽음 뱃지/볼드 **없음**(입장 전 메시지 미카운트).
2. 입장 후 새 메시지 도착 → **해당 채널만** 안읽음.
3. 기존 유저: 읽음/뱃지 동작 변화 없음(lastReadAt 우선 → 회귀 없음).
4. DM: 동작 변화 없음(since=null → 전체, 신규 유저는 옛 DM 없음).

- [ ] **Step 3: 최종 리뷰 → PR → (승인 후) 머지·배포**

---

## Self-Review (작성자 점검)

**1. 스펙 커버리지:**
- 기준선 우선순위(lastReadAt>channelMember>enrolledAt>null) → Task1 순수함수 + 테스트. ✅
- classes/[classId]/unread 적용 → Task2. ✅
- 전역 unread 적용(메시지+멘션) → Task3. ✅
- DM since=null 전체 유지 → Task2/3 분기. ✅
- 비공개=channelMember.createdAt → Task2/3 memberMap. ✅
- 기존 유저 회귀 없음(lastReadAt 우선) → 우선순위 1번. ✅
- 마이그레이션 불필요(다음 조회 자동 정상화) → 기준선 방식 자체. ✅

**2. 플레이스홀더 스캔:** 코드 스텝 실제 코드 포함. Task2/3의 일부는 기존 블록 교체(위치를 앵커로 명시). 모호 지시 없음. ✅

**3. 타입 일관성:** `resolveUnreadSince({lastReadAt, channelMemberCreatedAt, enrolledAt})` 시그니처 Task1=Task2=Task3 일치. `memberMap`/`readMap`/`enrolledAtByClass`/`classIdByChannel` 모두 Map<string, ...>. `since: Date|null` 사용 일관. ✅

**4. 비범위:** seed·ChannelGroup.addedAt·백필·ADMIN 동작변경 제외. ✅
