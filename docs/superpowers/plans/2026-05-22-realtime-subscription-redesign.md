# 실시간 구독 재설계 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 소켓 room 구독을 클라이언트 주도 → 서버 주도로 바꿔, 접속해 있으면 내가 멤버인 모든 채널·DM의 새 메시지가 reconnect·탭전환과 무관하게 항상 실시간 반영되게 한다.

**Architecture:** 소켓 연결(authentication) 시 서버가 그 사용자의 접근 가능 채널·DM room에 모두 `socket.join`(D1). 연결 중 멤버십 변화(채널 생성/삭제, DM 생성)는 서버가 `socketsJoin`/`socketsLeave`로 반영(D2). 추가로 `useUnreadCounts`를 클래스 스코프에서 분리해 글로벌 DM·클래스 전환에도 카운트가 유지되게 한다(D5). 메시지 broadcast(`channel:${id}` room)·기존 클라 join 코드·dwell/activity 코드는 **그대로 둔다**.

**Tech Stack:** apps/api Socket.io 4.x (+ Redis adapter), Prisma 6, Next.js. `canAccessChannelContent`(@campfire/shared).

> **참고 spec:** `docs/superpowers/specs/2026-05-22-realtime-subscription-redesign.md`

> ## 🚨 최우선 불변 조건 — 활동 데이터 절대 회귀 금지
> 이 plan은 소켓에 **`socket.join`(room 구독)을 추가만** 한다. **제거가 없다.**
> - `dwell_sessions`(체류)·`activity_sessions`(출석·활동시간) 관련 코드는 **한 줄도 건드리지 않는다.**
> - `chat:channel:join`·`chat:channels:join-batch`의 dwell/activity open 로직, 클라의 `socket-join-channels` dispatch — **전부 그대로 유지.**
> - 따라서 활동 리포트·대시보드·멤버상세 집계는 영향 0. (방금 P0~P2로 바로잡은 데이터가 깨지면 안 된다.)
> - 클라 join 코드 청소(D3)는 dwell/activity 책임 분리가 선행돼야 안전하므로 **이번 범위에서 제외 → 후속 spec.**
> - Task 5(검증)에서 활동 리포트 회귀 없음을 **DoD로 강제.**

---

## 사전 조사 (필독)

- [ ] `apps/api/src/server.ts:135-148` — connection 핸들러, `user:${id}` join 위치.
- [ ] `apps/api/src/socket/chat-handler.ts:113-230` — `chat:channels:join-batch` 핸들러. **두 가지를 함**: (a) `socket.join('channel:'+id)` 권한 판정(`:138-167`), (b) dwell create(`:172-227`). 이 권한 판정 로직이 auto-join으로 추출할 대상.
- [ ] `apps/api/src/socket/chat-handler.ts:17-110` — `chat:channel:join`(단일). 마찬가지로 socket.join + dwell open.
- [ ] `apps/api/src/socket/chat-handler.ts:592-622` — `channel:created`/`channel:deleted`/`channel:member:added` relay (멤버 user room fanout). DM은 `:573` `dm:created`.
- [ ] `apps/web/src/components/layout/AppShell.tsx:385,394,424,510` — `socket-join-channels` dispatch 지점.
- [ ] `apps/web/src/features/chat/hooks/useSocket.ts:52-112` — connect 시 재join + `socket-join-channels` 처리.
- [ ] `apps/web/src/features/chat/hooks/useMessages.ts:174-186,266,277` — `chat:channel:join`/`leave` + `socket-join-channels` dispatch.
- [ ] Socket.io 서버 API: `io.in('user:'+id).socketsJoin('channel:'+cid)` / `socketsLeave(...)` (v4, Redis adapter 호환).

---

## Task 1: 구독 대상 채널 계산 공통 함수 추출

**목표:** "사용자가 room 구독해야 할 채널·DM id 목록"을 구하는 순수 함수를 만든다. batch join의 권한 판정(`chat-handler.ts:138-167`)을 재사용 가능하게 추출.

**Files:**
- Create: `apps/api/src/socket/subscription.ts`
- Test: `apps/api/src/socket/subscription.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```ts
// subscription.test.ts — prisma·canAccessChannelContent를 mock해 권한 분기 검증
import { describe, it, expect, vi } from 'vitest';
import { resolveSubscribedChannelIds } from './subscription.js';

describe('resolveSubscribedChannelIds', () => {
  it('enrollment 클래스의 공개 채널 + 참여 DM을 포함, 권한 없는 비공개는 제외', async () => {
    const prisma = {
      enrollment: { findMany: vi.fn().mockResolvedValue([{ classId: 'c1', role: 'STUDENT' }]) },
      channel: { findMany: vi.fn()
        .mockResolvedValueOnce([ // 클래스 채널
          { id: 'pub', classId: 'c1', type: 'TEXT', isPrivate: false, name: 'general' },
          { id: 'priv', classId: 'c1', type: 'TEXT', isPrivate: true, name: 'secret' },
        ])
        .mockResolvedValueOnce([ // DM
          { id: 'dm1', type: 'DM', name: 'dm:userA:userB' },
        ]),
      },
    } as any;
    const canAccess = vi.fn().mockResolvedValue(false); // 비공개 거부
    const ids = await resolveSubscribedChannelIds(prisma, 'userA', 'STUDENT', canAccess, (name, uid) => name.includes(uid));
    expect(ids).toContain('pub');
    expect(ids).not.toContain('priv');
    expect(ids).toContain('dm1');
  });
});
```

- [ ] **Step 2: 실패 확인** — `pnpm --filter @campfire/api vitest run src/socket/subscription.test.ts` → FAIL(함수 없음).

- [ ] **Step 3: 구현**

```ts
// subscription.ts
import type { PrismaClient } from '@prisma/client';

/** 사용자가 메시지 수신을 위해 room 구독해야 할 channel id 목록 (공개+권한있는 비공개+참여 DM). */
export async function resolveSubscribedChannelIds(
  prisma: PrismaClient,
  userId: string,
  userRole: string,
  canAccess: (args: { prisma: PrismaClient; channelId: string; userId: string; enrollment: { role: string }; userRole: string }) => Promise<boolean>,
  isDmParticipant: (name: string, userId: string) => boolean,
): Promise<string[]> {
  const enrollments = await prisma.enrollment.findMany({
    where: { userId }, select: { classId: true, role: true },
  });
  const ids: string[] = [];
  for (const e of enrollments) {
    const channels = await prisma.channel.findMany({
      where: { classId: e.classId, type: { not: 'DM' } },
      select: { id: true, isPrivate: true },
    });
    for (const ch of channels) {
      if (ch.isPrivate) {
        const ok = await canAccess({ prisma, channelId: ch.id, userId, enrollment: { role: e.role }, userRole });
        if (!ok) continue;
      }
      ids.push(ch.id);
    }
  }
  const dms = await prisma.channel.findMany({
    where: { type: 'DM', name: { contains: userId } }, select: { id: true, name: true },
  });
  for (const dm of dms) if (isDmParticipant(dm.name, userId)) ids.push(dm.id);
  return [...new Set(ids)];
}
```

> 시그니처에 `canAccess`·`isDmParticipant`를 주입받아 테스트 가능하게. 실제 호출부에서 `canAccessChannelContent`·`isDmParticipant` 전달.

- [ ] **Step 4: 통과 확인** → PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/socket/subscription.ts apps/api/src/socket/subscription.test.ts
git commit -m "feat(socket): 구독 대상 채널 계산 공통 함수 추출"
```

---

## Task 2: 연결 시 서버 주도 auto-join

**목표:** 소켓 연결 시 `resolveSubscribedChannelIds` 결과를 모두 `socket.join`. (D1)

**Files:**
- Modify: `apps/api/src/server.ts` (connection 핸들러)

- [ ] **Step 1: connection 핸들러에 auto-join 추가**

`server.ts`의 `authedSocket.join('user:'+id)` 직후:

```ts
authedSocket.join(`user:${authedSocket.user.id}`);

// 서버 주도 구독 — 접근 가능한 모든 채널·DM room에 join (클라 join 보강 제거의 대체).
void (async () => {
  try {
    const ids = await resolveSubscribedChannelIds(
      prisma, authedSocket.user.id, authedSocket.user.role,
      canAccessChannelContent, isDmParticipant,
    );
    for (const id of ids) authedSocket.join(`channel:${id}`);
  } catch (err) {
    console.error('[socket] auto-join failed:', err);
  }
})();
```

import: `resolveSubscribedChannelIds`(subscription.js), `canAccessChannelContent`(@campfire/shared), `isDmParticipant`(lib/dm-name.js), `prisma`.

- [ ] **Step 2: typecheck** — `pnpm --filter @campfire/api typecheck` → exit 0.

- [ ] **Step 3: 수동 확인 (dev)** — 두 계정. B가 안 열어본 채널에 A가 메시지 → B 사이드바 unread +1 (auto-join 덕에 room 구독됨). 콘솔/`socket.rooms`로 join 확인.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/server.ts
git commit -m "feat(socket): 연결 시 접근 채널·DM 서버 주도 auto-join"
```

---

## Task 3: 동적 join/leave (연결 중 멤버십 변화)

**목표:** 채널 생성/삭제·DM 생성 relay 시 영향받는 사용자 소켓의 room을 갱신. (D2)

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts` (`channel:created`/`channel:deleted`/`channel:member:added` 핸들러 + `dm:created` 시점)

- [ ] **Step 1: channel:created relay에 socketsJoin 추가**

`channel:created` 핸들러(`:592`)에서 각 멤버 user room으로 emit할 때, 그 멤버 소켓을 채널 room에도 join:

```ts
const channelId = (data.channel as { id?: string })?.id;
for (const e of enrollments) {
  if (e.userId !== socket.user.id) {
    io.to(`user:${e.userId}`).emit('channel:created', data);
    if (channelId) io.in(`user:${e.userId}`).socketsJoin(`channel:${channelId}`);
  }
}
// 생성자 본인 소켓도 join (본인은 emit 제외했으므로 별도)
if (channelId) socket.join(`channel:${channelId}`);
```

> 비공개 채널은 멤버만 접근하나, `channel:created`는 클래스 전원에게 가던 기존 동작 유지 + join. 비공개 가시성은 메시지 단계에서 `canAccessChannelContent`가 아닌 room 멤버십으로 결정되므로, **비공개 채널은 `channel:member:added`로만 join**하도록 분기 (아래 Step 3). 공개 채널만 여기서 전원 join.

- [ ] **Step 2: channel:deleted relay에 socketsLeave 추가**

```ts
io.in(`channel:${data.channelId}`).socketsLeave(`channel:${data.channelId}`);
```
(emit은 기존대로.)

- [ ] **Step 3: 비공개 채널 멤버 추가 시 join**

`channel:member:added`(`:619`)에서 초대된 user 소켓을 join:
```ts
if (data.channelId) io.in(`user:${data.userId}`).socketsJoin(`channel:${data.channelId}`);
```
공개 채널 `channel:created` Step 1은 공개(`isPrivate=false`)만 전원 join하도록 조건 추가. 비공개는 이 경로로만.

- [ ] **Step 4: dm:created 시 양측 join**

`dm:created`(`:573`) emit 직후, 대상·생성자 소켓을 DM room에 join:
```ts
io.in(`user:${data.targetUserId}`).socketsJoin(`channel:${data.channelId}`);
io.in(`user:${socket.user.id}`).socketsJoin(`channel:${data.channelId}`);
```

- [ ] **Step 5: typecheck** → exit 0.

- [ ] **Step 6: 수동 확인** — A가 새 채널 생성 → B(멤버) 즉시 그 채널 메시지 unread. A가 B에게 첫 DM → B DM unread 즉시.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/socket/chat-handler.ts
git commit -m "feat(socket): 채널/DM 생성·삭제 시 서버 주도 room join/leave"
```

---

## Task 4: useUnreadCounts 클래스 스코프 분리 (D5)

**목표:** unread 카운트를 사용자 전역으로 관리해 글로벌 DM 화면(`classId=null`)·클래스 전환에서도 유지·복원되게 한다. **unread 표시 레이어만 — 활동 데이터(dwell/activity)와 완전 무관.**

**Files:**
- Create: `apps/web/src/app/api/v1/unread/route.ts` (전역 unread)
- Modify: `apps/web/src/features/chat/hooks/useUnreadCounts.ts`
- Modify: `apps/web/src/components/layout/AppShell.tsx` (classId 인자 제거)

- [ ] **Step 1: 전역 unread API 신설**

기존 `apps/web/src/app/api/v1/classes/[classId]/unread/route.ts` 로직을 참고해, classId 없이 **사용자의 모든 enrollment 채널(권한 필터) + 참여 DM**의 unread를 반환:

```ts
// /api/v1/unread/route.ts — 전 클래스 + DM unread
// 1. enrollment 전체 조회 → 각 클래스 채널(type != DM) canAccessChannelContent 필터
// 2. DM (type='DM', name contains userId)
// 3. channelReadState + message.count(gt lastReadAt) — 기존 unread route와 동일 패턴
// 반환: { data: [{ channelId, unreadCount }] }
```

- [ ] **Step 2: useUnreadCounts에서 classId 제거**

```ts
// 시그니처: useUnreadCounts(activeChannelId, socket)  ← classId 제거
// fetchUnread: GET /api/v1/unread (classId 무관, 1회)
// 클래스 전환 시 재fetch·전체교체 없음 → 카운트 리셋 사라짐
// 증가 리스너(chat:message:received)·markAsRead는 그대로
```
- `if (!classId) return` 가드 제거. fetch는 항상 전역으로.
- 클래스 전환에 따른 `setCounts(map)` 전체 교체 제거 — 초기 1회 fetch + 실시간 증가만.

- [ ] **Step 3: AppShell 호출부 수정** — `useUnreadCounts(selectedClassId, ...)` → `useUnreadCounts(activeChannelId, socket)`. selectedClassId 의존 제거.

- [ ] **Step 4: typecheck + 기존 unread route 테스트** → exit 0.

- [ ] **Step 5: 수동 확인** — 글로벌 DM 화면(`/dm/...`)에서도 DM unread 복원·실시간. 클래스 A→B 전환 후 A의 채널 unread가 유지됨.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/api/v1/unread/route.ts apps/web/src/features/chat/hooks/useUnreadCounts.ts apps/web/src/components/layout/AppShell.tsx
git commit -m "fix(chat): unread를 전역 스코프로 (글로벌 DM·클래스 전환에도 유지)"
```

> ⚠️ 기존 `/classes/{classId}/unread` route는 다른 사용처가 있을 수 있으니 **삭제하지 말 것** (grep 확인 후 미사용이면 후속 정리). 활동 데이터·dwell 무관.

---

## Task 5: 전체 검증 (활동 데이터 회귀 없음 강제)

- [ ] **Step 1: 정적 검증**: `pnpm --filter @campfire/api typecheck && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/api vitest run src/socket` → 모두 exit 0.

- [ ] **Step 2: 🚨 활동 데이터 회귀 없음 (필수 DoD)**
  - 이번 변경은 `socket.join` 추가만이므로 dwell·activity 코드는 안 건드림 — 정적으로 회귀 불가.
  - 그래도 확인: 채널 진입 시 `dwell_sessions`·`activity_sessions` row가 기존과 동일하게 생성되는지 (dev에서 채널 열고 DB 확인). 활동 리포트·대시보드 수치가 변경 전과 동일.
  - `git diff`로 dwell/activity 관련 파일(`activity-session.ts`, `dwell-session.ts`, chat-handler의 dwell/activity 블록)이 **변경되지 않았음**을 확인.

- [ ] **Step 3: 실시간성 수동 검증 (핵심 — 2 계정/2 탭)**

spec §6 시나리오 1~5 전부:
  1. B 안 열어본 채널에 A 메시지 → B 사이드바 unread +1
  2. B 안 열어본 DM에 A 메시지 → B DM unread +1·하이라이트
  3. B reconnect(탭 백그라운드/네트워크 끊김) 후 A 메시지 → B unread 갱신
  4. A 새 채널 생성 → B(멤버) 즉시 그 채널 메시지 unread
  5. 현재 보고 있는 채널은 unread 증가 안 함

- [ ] **Step 4: 대량 채널 지연 측정**: 클래스 50~100채널 계정 연결 시 auto-join 지연 체감. 1s 내 구독 완료 목표. 초과 시 채널 조회 쿼리 최적화(클래스별 findMany 루프 → 단일 쿼리).

---

## 위험 / 주의
- **🚨 활동 데이터**: auto-join은 `socket.join` 추가만, Task 4는 unread 표시 레이어만 — dwell·activity 코드 미변경이 불변 조건. Task 5 Step 2에서 회귀 없음을 git diff + DB로 강제 확인.
- **auto-join 비용**: 연결마다 enrollment·채널 조회 + N join. Redis adapter에서 join은 가볍지만 채널 조회 쿼리는 클래스 수만큼. 대량 시 단일 쿼리 최적화.
- **Redis adapter**: 운영은 `@socket.io/redis-adapter` 사용. `socketsJoin`/`socketsLeave`는 Socket.io v4에서 adapter 통해 멀티노드 전파 지원 — 단일/멀티 모두 안전.
- **검증 자동화 한계**: 실시간성은 단위 테스트 불가 → 2계정 수동 시나리오가 DoD. subscription 순수 함수만 단위 테스트.
- **비공개 채널 초기 멤버 (minor)**: 채널 생성 직후 초기 멤버에게 실시간 join이 누락될 수 있음(`channel:member:added` 미발화 케이스). 새로고침/재연결 시 auto-join으로 복구. 후속에서 정밀화.

## 후속 (별도 spec — 이번 범위 제외)
- **D3 클라 join 코드 청소**: `socket-join-channels`·`chat:channels:join-batch`·`chat:channel:join`의 room 구독 부분 제거. **단, batch/단일 join이 dwell·activity-session open도 트리거하므로**, 그 책임을 명확한 경로(연결 시 또는 활성 채널)로 분리한 뒤에야 안전하게 제거 가능. 섣불리 제거하면 출석·활동시간 회귀 → 반드시 dwell/activity 리팩터와 함께.

## Self-Review 체크
- D1 → Task 1·2 ✅ / D2 → Task 3 ✅ / D5(unread 전역) → Task 4 ✅ / D4(broadcast 유지) → 변경 없음 ✅
- D3(클라 join 청소) → 후속으로 분리 (dwell/activity 회귀 위험) ✅
- 🚨 활동 데이터 불변: auto-join은 추가만 / Task 4는 unread 표시 레이어만 → dwell·activity 코드 미변경. Task 5 Step 2에서 git diff·DB 강제 ✅
- 모든 화면 커버: 클래스 선택(Task 1~3 room 구독) + 글로벌 DM·클래스 전환(Task 4 전역 unread) = 슬랙/디스코드 동작 ✅
- reconnect 자동 복원(connection 재실행) ✅ / Redis adapter socketsJoin 호환 ✅
