# Activity Tracking Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 자동 IDLE 전환 + ActivitySession (B 라이프사이클) + 클래스 설정 모달의 새 탭 "수강생 현황" 대시보드 — 현재 상태/마지막 활동/오늘 진입/오늘 누적 활동시간을 management+ 권한자에게 실시간 노출.

**Architecture:** apps/web에 useAutoIdle 훅 마운트 (전역) — 사용자 무활동 5분 자동 IDLE 전환. apps/api 신규 `activity-session.ts` 모듈이 in-memory state + DB activity_sessions row 라이프사이클 관리. chat-handler/presence-handler가 START·END 이벤트 hook. 신규 GET endpoint가 클래스별 그리드 데이터 응답. socket presence event 실시간 갱신 + 30초 polling refresh.

**Tech Stack:** Next.js 15 App Router, Prisma 6, TypeScript strict, Socket.io 4.x, vitest, Tailwind, lucide-react.

**Spec reference:** `docs/superpowers/specs/2026-05-12-activity-tracking-phase1-design.md`

---

## File Structure

### 신규 파일

```
prisma/migrations/<timestamp>_add_activity_sessions/migration.sql

apps/api/src/lib/
├─ activity-session.ts                                     # 라이프사이클 + in-memory state + DB I/O
└─ activity-session.test.ts                                # 단위 테스트

apps/web/src/hooks/
├─ useAutoIdle.ts                                          # 자동 IDLE 전환 hook
└─ useAutoIdle.test.ts

apps/web/src/app/api/v1/classes/[classId]/activity/
└─ route.ts                                                # GET — 멤버별 활동 통계 dashboard payload

apps/web/src/components/ui/ClassSettingsModal/tabs/
├─ ClassActivityTab.tsx                                    # 그리드 UI
└─ ClassActivityTab/
   ├─ _lib.ts                                              # 정렬·포맷 유틸
   └─ _lib.test.ts
```

### 수정 파일

```
prisma/schema.prisma                                       # ActivitySession model + User/Class reverse relations
apps/api/src/socket/chat-handler.ts                        # chat:channel:join → activity-session.openSession 호출
apps/api/src/socket/presence-handler.ts                    # status update + disconnect → 세션 라이프사이클
apps/api/src/server.ts                                     # startup orphan cleanup 호출
apps/web/src/components/layout/AppShell.tsx                # useAutoIdle 마운트
apps/web/src/components/ui/ClassSettingsModal.tsx          # 'activity' 탭 wire
apps/web/src/components/ui/ClassSettingsModal/_lib.ts      # TAB_IDS + TAB_LABELS 확장
packages/shared/src/contracts/index.ts                     # ActivityMemberDto 추가
```

---

## Task 순서

| # | Task | 의존성 |
|---|---|---|
| 1 | Prisma schema + migration (ActivitySession) | — |
| 2 | Shared contracts (ActivityMemberDto) | 1 |
| 3 | apps/api activity-session.ts 모듈 + 단위 테스트 | 1 |
| 4 | apps/api server.ts startup orphan cleanup 호출 | 3 |
| 5 | apps/api chat-handler.ts hook — chat:channel:join → openSession | 3 |
| 6 | apps/api presence-handler.ts 확장 — status update + disconnect | 3 |
| 7 | apps/web useAutoIdle hook + 단위 테스트 | — |
| 8 | apps/web AppShell.tsx에 useAutoIdle 마운트 | 7 |
| 9 | apps/web GET /api/v1/classes/[classId]/activity endpoint | 1, 2 |
| 10 | apps/web ClassActivityTab/_lib.ts + 테스트 | 2 |
| 11 | apps/web ClassActivityTab.tsx 컴포넌트 | 9, 10 |
| 12 | ClassSettingsModal TAB_IDS + tab wire | 11 |
| 13 | 전체 verify + 운영 검증 절차 | 1~12 |

---

## Task 1: Prisma schema + migration (ActivitySession)

**Files:**
- Modify: `prisma/schema.prisma` (User/Class에 reverse relation 추가 + 신규 모델)
- Create: `prisma/migrations/<timestamp>_add_activity_sessions/migration.sql` (자동 생성)

- [ ] **Step 1: User 모델에 reverse relation 추가**

`prisma/schema.prisma`의 `model User { ... }` 블록 내 relation 목록 (`favorites ...` 줄 근처) 끝에 다음 줄 추가:

```prisma
  activitySessions    ActivitySession[]
```

- [ ] **Step 2: Class 모델에 reverse relation 추가**

`prisma/schema.prisma`의 `model Class { ... }` 블록 내 relation 목록 (`autoMessages` 줄 근처) 끝에 다음 줄 추가:

```prisma
  activitySessions ActivitySession[]
```

- [ ] **Step 3: ActivitySession 모델 추가**

`prisma/schema.prisma` 파일 끝 (`@@map("auto_messages")` 모델 다음)에 추가:

```prisma
model ActivitySession {
  id         String    @id @default(uuid()) @db.Uuid
  userId     String    @map("user_id")
  classId    String    @map("class_id")
  startedAt  DateTime  @map("started_at")
  endedAt    DateTime? @map("ended_at")
  durationMs Int?      @map("duration_ms")
  createdAt  DateTime  @default(now()) @map("created_at")

  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@index([userId, classId, startedAt])
  @@index([classId, startedAt])
  @@index([endedAt])
  @@map("activity_sessions")
}
```

주의: `userId`는 `User.id`(`String @default(uuid())`)와 같은 타입이어야 함. User.id는 `@db.Uuid` 명시 없으므로 ActivitySession.userId도 `@db.Uuid` 없이 정의. (위 코드는 이미 그렇게 작성됨 — userId/classId에 `@db.Uuid` 없음.)

하지만 `id`는 prisma 관행에 따라 `@db.Uuid`로 통일하지 않음. ClassBot/AutoMessage 모델 보면 id는 `String @id @default(uuid())`로 적용 — `@db.Uuid` 없음. 위 코드 id에서 `@db.Uuid` 제거:

```prisma
  id         String    @id @default(uuid())
```

수정 후 모델 전체:

```prisma
model ActivitySession {
  id         String    @id @default(uuid())
  userId     String    @map("user_id")
  classId    String    @map("class_id")
  startedAt  DateTime  @map("started_at")
  endedAt    DateTime? @map("ended_at")
  durationMs Int?      @map("duration_ms")
  createdAt  DateTime  @default(now()) @map("created_at")

  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@index([userId, classId, startedAt])
  @@index([classId, startedAt])
  @@index([endedAt])
  @@map("activity_sessions")
}
```

- [ ] **Step 4: prisma format 확인**

Run:
```bash
pnpm prisma format
```

Expected: schema가 formatted, no error.

- [ ] **Step 5: 마이그레이션 생성**

Run (개발 DB가 로컬 docker postgres에 떠있는지 먼저 확인. 없으면 `docker compose -f infra/docker/docker-compose.yml up -d postgres`):

```bash
pnpm prisma migrate dev --name add_activity_sessions
```

Expected: `prisma/migrations/<timestamp>_add_activity_sessions/migration.sql` 생성 + DB 적용. 출력에 "Applied migration" 표시.

- [ ] **Step 6: 마이그레이션 SQL 확인**

`prisma/migrations/<timestamp>_add_activity_sessions/migration.sql` 파일 열어 다음 내용이 모두 있는지 검수:
- `CREATE TABLE "activity_sessions" (...)`
- foreign key constraints (user_id, class_id, CASCADE)
- 3개 인덱스: `activity_sessions_user_id_class_id_started_at_idx`, `activity_sessions_class_id_started_at_idx`, `activity_sessions_ended_at_idx`

- [ ] **Step 7: 커밋**

```bash
git add prisma/schema.prisma prisma/migrations/
git commit -m "feat(db): add ActivitySession model + migration

Phase 1 of activity tracking. Records ONLINE↔IDLE toggle intervals
per (user, class). 90-day retention enforced in Phase 3 rollup."
```

---

## Task 2: Shared contracts (ActivityMemberDto)

**Files:**
- Modify: `packages/shared/src/contracts/index.ts`

- [ ] **Step 1: 테스트는 생략 (type 정의)**

shared contracts는 단순 type만 추가 — 테스트 불요.

- [ ] **Step 2: ActivityMemberDto 추가**

`packages/shared/src/contracts/index.ts` 파일 끝 (최하단)에 추가:

```ts
// ── Activity tracking ────────────────────────────────────
// Phase 1: 클래스별 멤버 활동 통계.
// spec: 2026-05-12-activity-tracking-phase1-design.md

export interface ActivityMemberDto {
  userId: string;
  name: string;
  avatarUrl: string | null;
  role: 'INSTRUCTOR' | 'ASSISTANT' | 'MANAGER' | 'MENTOR' | 'STUDENT';
  status: 'online' | 'idle' | 'dnd' | 'offline';
  statusMessage: string | null;
  statusEmoji: string | null;
  /** 오늘 첫 ActivitySession.startedAt (KST 기준 오늘 첫 진입). null = 오늘 미진입. */
  firstEnteredAt: string | null;
  /** 오늘 누적 활동 ms. 현재 열린 세션은 (now - startedAt) 포함. */
  activeMs: number;
  /** 가장 최근 ActivitySession.startedAt — "마지막 활동" 표시용. null = 오늘 활동 없음. */
  lastActivityAt: string | null;
}

export interface ClassActivityResponseDto {
  data: { members: ActivityMemberDto[] };
}
```

- [ ] **Step 3: shared 빌드 확인**

Run:
```bash
pnpm --filter @campfire/shared build
```

Expected: error 0건.

- [ ] **Step 4: 커밋**

```bash
git add packages/shared/src/contracts/index.ts
git commit -m "feat(shared): add ActivityMemberDto + ClassActivityResponseDto"
```

---

## Task 3: apps/api activity-session.ts 모듈 + 테스트

**Files:**
- Create: `apps/api/src/lib/activity-session.ts`
- Create: `apps/api/src/lib/activity-session.test.ts`

- [ ] **Step 1: 테스트 파일 작성**

`apps/api/src/lib/activity-session.test.ts`:

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { _resetForTests, openSession, closeSession, recordChannelEnter, cleanupOrphans, getOpenSessionKey } from './activity-session.js';

const prismaMock = {
  activitySession: {
    create: vi.fn(),
    update: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
};

vi.mock('./prisma.js', () => ({
  prisma: prismaMock,
}));

beforeEach(() => {
  _resetForTests();
  prismaMock.activitySession.create.mockReset();
  prismaMock.activitySession.update.mockReset();
  prismaMock.activitySession.findMany.mockReset();
  prismaMock.activitySession.updateMany.mockReset();
});

describe('openSession', () => {
  it('첫 호출 시 row 생성 + state 등록', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-1' });
    await openSession('user-1', 'class-A');
    expect(prismaMock.activitySession.create).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBe('sess-1');
  });

  it('이미 열린 세션이 있으면 ref count 증가, 새 row 생성 안 함', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-1' });
    await openSession('user-1', 'class-A');
    await openSession('user-1', 'class-A'); // 같은 user/class 두 번째 탭
    expect(prismaMock.activitySession.create).toHaveBeenCalledOnce();
  });
});

describe('closeSession', () => {
  it('단일 탭 close 시 row UPDATE (endedAt, durationMs)', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-1' });
    const start = Date.now();
    vi.setSystemTime(start);
    await openSession('user-1', 'class-A');

    vi.setSystemTime(start + 60_000); // 1분 후
    await closeSession('user-1', 'class-A');

    expect(prismaMock.activitySession.update).toHaveBeenCalledWith({
      where: { id: 'sess-1' },
      data: expect.objectContaining({ durationMs: 60_000 }),
    });
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
  });

  it('멀티탭: ref count 1로 감소, row 유지', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-1' });
    await openSession('user-1', 'class-A');
    await openSession('user-1', 'class-A');

    await closeSession('user-1', 'class-A');
    expect(prismaMock.activitySession.update).not.toHaveBeenCalled();
    expect(getOpenSessionKey('user-1', 'class-A')).toBe('sess-1');

    await closeSession('user-1', 'class-A');
    expect(prismaMock.activitySession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
  });

  it('열린 세션 없을 때 close 호출은 no-op', async () => {
    await closeSession('user-1', 'class-A');
    expect(prismaMock.activitySession.update).not.toHaveBeenCalled();
  });
});

describe('recordChannelEnter (클래스 이동 처리)', () => {
  it('첫 채널 진입 시 새 세션 open', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-A' });
    await recordChannelEnter('user-1', 'class-A');
    expect(prismaMock.activitySession.create).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBe('sess-A');
  });

  it('다른 클래스 진입 시 이전 세션 close + 새 세션 open', async () => {
    prismaMock.activitySession.create
      .mockResolvedValueOnce({ id: 'sess-A' })
      .mockResolvedValueOnce({ id: 'sess-B' });

    await recordChannelEnter('user-1', 'class-A');
    await recordChannelEnter('user-1', 'class-B');

    expect(prismaMock.activitySession.update).toHaveBeenCalledOnce();
    expect(prismaMock.activitySession.create).toHaveBeenCalledTimes(2);
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
    expect(getOpenSessionKey('user-1', 'class-B')).toBe('sess-B');
  });

  it('같은 클래스에 다시 진입 (이미 열려있음) → no-op', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-A' });
    await recordChannelEnter('user-1', 'class-A');
    prismaMock.activitySession.create.mockReset();

    await recordChannelEnter('user-1', 'class-A');
    expect(prismaMock.activitySession.create).not.toHaveBeenCalled();
  });
});

describe('cleanupOrphans', () => {
  it('endedAt=null인 row들을 startedAt + min(24h, now-startedAt) 으로 close', async () => {
    const now = new Date('2026-05-12T12:00:00Z');
    vi.setSystemTime(now);

    const sixHoursAgo = new Date(now.getTime() - 6 * 60 * 60_000);
    const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60_000);

    prismaMock.activitySession.findMany.mockResolvedValueOnce([
      { id: 'orphan-1', startedAt: sixHoursAgo },
      { id: 'orphan-2', startedAt: fortyEightHoursAgo },
    ]);
    prismaMock.activitySession.update.mockResolvedValue({});

    await cleanupOrphans();

    expect(prismaMock.activitySession.update).toHaveBeenCalledTimes(2);
    const call1 = prismaMock.activitySession.update.mock.calls[0]![0];
    expect(call1.where).toEqual({ id: 'orphan-1' });
    expect(call1.data.durationMs).toBe(6 * 60 * 60_000);

    const call2 = prismaMock.activitySession.update.mock.calls[1]![0];
    expect(call2.where).toEqual({ id: 'orphan-2' });
    expect(call2.data.durationMs).toBe(24 * 60 * 60_000); // 24h cap
  });
});
```

- [ ] **Step 2: 테스트 실행 (실패 확인)**

Run:
```bash
pnpm --filter @campfire/api test -- activity-session.test
```

Expected: FAIL — module not found (`./activity-session.js`).

- [ ] **Step 3: activity-session.ts 구현**

`apps/api/src/lib/activity-session.ts`:

```ts
import { prisma } from './prisma.js';

// in-memory ref-counted state.
// key = `${userId}:${classId}`, value = { sessionId, refCount }.
const openSessions = new Map<string, { sessionId: string; refCount: number }>();

function key(userId: string, classId: string): string {
  return `${userId}:${classId}`;
}

/** 테스트용 — 모듈 state 초기화. production code에서 호출 금지. */
export function _resetForTests(): void {
  openSessions.clear();
}

/** 테스트용 — 현재 열린 세션 id 조회 (없으면 null). */
export function getOpenSessionKey(userId: string, classId: string): string | null {
  return openSessions.get(key(userId, classId))?.sessionId ?? null;
}

/**
 * 새 ActivitySession 시작 (또는 기존 세션 ref count 증가).
 * - 처음 호출: DB INSERT + state 등록 (refCount=1)
 * - 동일 user/class 추가 호출: refCount++ 만 (멀티탭 케이스)
 */
export async function openSession(userId: string, classId: string): Promise<void> {
  const k = key(userId, classId);
  const existing = openSessions.get(k);
  if (existing) {
    existing.refCount += 1;
    return;
  }

  const row = await prisma.activitySession.create({
    data: {
      userId,
      classId,
      startedAt: new Date(),
    },
    select: { id: true },
  });
  openSessions.set(k, { sessionId: row.id, refCount: 1 });
}

/**
 * ActivitySession 종료 (또는 ref count 감소).
 * - refCount > 1: 감소만, row 유지
 * - refCount = 1: row UPDATE (endedAt, durationMs) + state 제거
 * - state 없음: no-op
 */
export async function closeSession(userId: string, classId: string): Promise<void> {
  const k = key(userId, classId);
  const state = openSessions.get(k);
  if (!state) return;

  if (state.refCount > 1) {
    state.refCount -= 1;
    return;
  }

  const now = new Date();
  await prisma.activitySession.update({
    where: { id: state.sessionId },
    data: {
      endedAt: now,
      durationMs: now.getTime() - (await getSessionStartMs(state.sessionId, now)),
    },
  });
  openSessions.delete(k);
}

/**
 * 메모리에 startedAt 캐싱 안 하므로 close 시점에 다시 조회.
 * (durationMs를 정확히 계산하려면 startedAt 필요)
 * NOTE: in-memory에 startedAt 캐시 추가하면 DB 조회 1회 절약 가능 — 후속 최적화.
 */
async function getSessionStartMs(sessionId: string, fallback: Date): Promise<number> {
  const row = await prisma.activitySession.findUnique({
    where: { id: sessionId },
    select: { startedAt: true },
  });
  return row?.startedAt.getTime() ?? fallback.getTime();
}

/**
 * 채널 join 이벤트 처리. 채널이 속한 클래스의 세션 라이프사이클 갱신.
 * - 동일 클래스 이미 열려있음: no-op (refCount 증가 안 함 — chat:channel:join이 같은 user의 같은 클래스 여러 채널에서 발생 가능)
 * - 다른 클래스 열려있음: 이전 close + 새 open
 * - 열린 세션 없음: open
 */
export async function recordChannelEnter(userId: string, classId: string): Promise<void> {
  // 같은 클래스에 이미 열린 세션 있으면 no-op
  if (openSessions.has(key(userId, classId))) return;

  // 다른 클래스에 열린 세션 있으면 close (이동)
  for (const [k, state] of openSessions.entries()) {
    if (k.startsWith(`${userId}:`)) {
      const otherClassId = k.slice(userId.length + 1);
      const now = new Date();
      const startMs = await getSessionStartMs(state.sessionId, now);
      await prisma.activitySession.update({
        where: { id: state.sessionId },
        data: { endedAt: now, durationMs: now.getTime() - startMs },
      });
      openSessions.delete(k);
      // 멀티 클래스 동시 열림은 정상 케이스 아님 (chat은 1 클래스 active) — 1개만 close 후 break
      break;
    }
  }

  // 새 클래스 세션 open
  const row = await prisma.activitySession.create({
    data: { userId, classId, startedAt: new Date() },
    select: { id: true },
  });
  openSessions.set(key(userId, classId), { sessionId: row.id, refCount: 1 });
}

/**
 * 서버 startup 시 호출. endedAt=null인 row 모두 close.
 * - 6h 미만 경과: 실제 경과 시간으로 close
 * - 24h 이상 경과: 24h cap으로 close (잘못된 long-running orphan 방지)
 */
export async function cleanupOrphans(): Promise<void> {
  const orphans = await prisma.activitySession.findMany({
    where: { endedAt: null },
    select: { id: true, startedAt: true },
  });
  const now = Date.now();
  const TWENTY_FOUR_H_MS = 24 * 60 * 60_000;

  for (const o of orphans) {
    const elapsed = now - o.startedAt.getTime();
    const durationMs = Math.min(elapsed, TWENTY_FOUR_H_MS);
    const endedAt = new Date(o.startedAt.getTime() + durationMs);
    await prisma.activitySession.update({
      where: { id: o.id },
      data: { endedAt, durationMs },
    });
  }

  if (orphans.length > 0) {
    // eslint-disable-next-line no-console
    console.log(`[activity-session] cleanupOrphans closed ${orphans.length} rows`);
  }
}
```

- [ ] **Step 4: 테스트 재실행 (통과 확인)**

Run:
```bash
pnpm --filter @campfire/api test -- activity-session.test
```

Expected: PASS. 8개 테스트 모두 통과.

- [ ] **Step 5: typecheck**

Run:
```bash
pnpm --filter @campfire/api typecheck
```

Expected: error 0건.

- [ ] **Step 6: 커밋**

```bash
git add apps/api/src/lib/activity-session.ts apps/api/src/lib/activity-session.test.ts
git commit -m "feat(api): activity-session lib — ref-counted session lifecycle

- openSession / closeSession: 멀티탭 ref count 처리
- recordChannelEnter: 클래스 이동 시 이전 close + 새 open
- cleanupOrphans: startup 시 endedAt=null row close (24h cap)"
```

---

## Task 4: server.ts startup orphan cleanup 호출

**Files:**
- Modify: `apps/api/src/server.ts`

- [ ] **Step 1: import 추가**

`apps/api/src/server.ts`의 import 영역 (`initAutoMessageScheduler, syncJob` import 줄 근처)에 추가:

```ts
import { cleanupOrphans } from './lib/activity-session.js';
```

- [ ] **Step 2: start() 함수 내 호출 추가**

`apps/api/src/server.ts`의 `start()` 함수에서 `initAutoMessageScheduler(io)` 호출 다음에 추가:

```ts
  // 활동 세션 orphan cleanup — 직전 startup 이후 close되지 않은 row 닫기
  try {
    await cleanupOrphans();
  } catch (err) {
    console.error('[activity-session] cleanupOrphans failed:', err);
    // 실패해도 서버는 가동 — 다음 startup 시 다시 시도
  }
```

- [ ] **Step 3: typecheck**

Run:
```bash
pnpm --filter @campfire/api typecheck
```

Expected: error 0건.

- [ ] **Step 4: 커밋**

```bash
git add apps/api/src/server.ts
git commit -m "feat(api): cleanupOrphans on startup"
```

---

## Task 5: chat-handler.ts hook — chat:channel:join → recordChannelEnter

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts`

- [ ] **Step 1: import 추가**

`apps/api/src/socket/chat-handler.ts`의 import 영역에 추가:

```ts
import { recordChannelEnter } from '../lib/activity-session.js';
```

- [ ] **Step 2: chat:channel:join 핸들러 끝에 hook 추가**

`socket.on('chat:channel:join', async (channelId: string) => { ... })` 블록 마지막 `socket.join(\`channel:${channelId}\`);` 다음에 추가 (DM은 제외 — DM은 classId 없으므로 join 차단이 위에서 끝남):

```ts
    // 활동 세션 라이프사이클 — 클래스 채널 진입 시 (DM 제외).
    // 같은 사용자가 다른 클래스로 이동하면 lib가 이전 세션을 close.
    try {
      await recordChannelEnter(socket.user.id, channel.classId);
    } catch (err) {
      console.error('[activity-session] recordChannelEnter failed:', err);
      // 활동 추적 실패는 채팅 동작에 영향 주지 않음
    }
```

이 코드는 `socket.join(\`channel:${channelId}\`);` 바로 다음 줄에 위치. DM 케이스는 이 줄 전에 early return으로 처리되므로 안전.

같은 핸들러 내 `chat:channels:join-batch` (배치)에도 hook 필요. 배치 join은 사용자가 사이드바 로딩 시 여러 채널 한 번에 join. 클래스 이동은 발생하지 않으므로 "현재 사용자가 어디 클래스에 있는가"를 명확히 가릴 수 없음. **결정: batch join에서는 activity-session 트리거 X.** (활동 세션 시작은 명시적 channel:join에서만 — 사용자가 채널을 실제로 보는 시점 기준)

- [ ] **Step 3: typecheck**

Run:
```bash
pnpm --filter @campfire/api typecheck
```

Expected: error 0건.

- [ ] **Step 4: 커밋**

```bash
git add apps/api/src/socket/chat-handler.ts
git commit -m "feat(api): chat:channel:join triggers activity session"
```

---

## Task 6: presence-handler.ts 확장 — status update + disconnect

**Files:**
- Modify: `apps/api/src/socket/presence-handler.ts`

- [ ] **Step 1: import 추가**

`apps/api/src/socket/presence-handler.ts`의 import 영역에 추가:

```ts
import { closeSession, openSession, recordChannelEnter as _unused } from '../lib/activity-session.js';
```

(주: recordChannelEnter는 여기서 직접 안 쓰지만, 일관성 위해 import만. unused 표시. 또는 빼도 됨.)

수정: import에서 recordChannelEnter는 제외:

```ts
import { closeSession, openSession } from '../lib/activity-session.js';
```

- [ ] **Step 2: user:status:update 핸들러 내 라이프사이클 트리거**

`socket.on('user:status:update', async (data) => { ... })` 핸들러에서 `io.emit('presence:update', ...)` 호출 직전에 추가:

```ts
    // ActivitySession 라이프사이클:
    // - ONLINE으로 전환: 사용자가 현재 어떤 클래스에 있다면 새 세션 시작 (channel-handler에서 이미 처리됨, 여기선 IDLE→ONLINE 케이스만)
    // - IDLE/DND/INVISIBLE로 전환: 모든 열린 세션 close
    try {
      if (presence.status === 'IDLE' || presence.status === 'DND' || presence.status === 'INVISIBLE') {
        // 이 사용자의 모든 열린 클래스 세션 close
        // 어떤 클래스에 열려있는지는 lib 내부 state에서만 알 수 있으므로,
        // close API는 user/class 단위지만 여기선 "이 사용자의 모든 클래스" 필요 → 일단 모든 enrollment 클래스 close 시도
        // (대부분 1개만 열려있어 1번만 의미 있음)
        // 실제로 user 단위 closeAll API가 필요. lib에 추가하자.
        // → 여기선 일단 closeSession 호출 X. lib API 확장 필요 (다음 step).
      }
    } catch (err) {
      console.error('[activity-session] status transition failed:', err);
    }
```

- [ ] **Step 3: lib에 closeAllForUser 추가**

위 step 2를 잘 처리하려면 user 단위 close API가 필요. `apps/api/src/lib/activity-session.ts`에 추가:

```ts
/**
 * 특정 사용자의 모든 열린 세션 close. IDLE/DND/INVISIBLE 전환 시 호출.
 * ref count 무시 — 강제 close (status가 active 아니면 어느 탭이든 활동 X로 간주).
 */
export async function closeAllForUser(userId: string): Promise<void> {
  const prefix = `${userId}:`;
  const keysToClose: string[] = [];
  for (const k of openSessions.keys()) {
    if (k.startsWith(prefix)) keysToClose.push(k);
  }
  for (const k of keysToClose) {
    const state = openSessions.get(k);
    if (!state) continue;
    const now = new Date();
    const startMs = await getSessionStartMs(state.sessionId, now);
    await prisma.activitySession.update({
      where: { id: state.sessionId },
      data: { endedAt: now, durationMs: now.getTime() - startMs },
    });
    openSessions.delete(k);
  }
}
```

- [ ] **Step 4: lib 테스트 추가**

`apps/api/src/lib/activity-session.test.ts` 끝에 추가:

```ts
describe('closeAllForUser', () => {
  it('한 사용자의 모든 열린 세션 close', async () => {
    prismaMock.activitySession.create
      .mockResolvedValueOnce({ id: 'sess-A' });
    prismaMock.activitySession.findUnique = vi.fn().mockResolvedValue({ startedAt: new Date() });

    await openSession('user-1', 'class-A');
    expect(getOpenSessionKey('user-1', 'class-A')).toBe('sess-A');

    const { closeAllForUser } = await import('./activity-session.js');
    await closeAllForUser('user-1');

    expect(prismaMock.activitySession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
  });
});
```

또한 file top의 `import { ... }` 줄에 `closeAllForUser` 추가:

```ts
import { _resetForTests, openSession, closeSession, recordChannelEnter, cleanupOrphans, getOpenSessionKey, closeAllForUser } from './activity-session.js';
```

(위 describe 내부 dynamic import는 제거, top-level import로 통일)

수정 후 describe:

```ts
describe('closeAllForUser', () => {
  it('한 사용자의 모든 열린 세션 close', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-A' });
    // getSessionStartMs는 findUnique 호출 — 모킹 추가
    (prismaMock.activitySession as { findUnique?: ReturnType<typeof vi.fn> }).findUnique = vi.fn().mockResolvedValue({ startedAt: new Date() });

    await openSession('user-1', 'class-A');
    expect(getOpenSessionKey('user-1', 'class-A')).toBe('sess-A');

    await closeAllForUser('user-1');
    expect(prismaMock.activitySession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
  });
});
```

또한 file 최상단의 prismaMock 정의에 `findUnique` 추가:

```ts
const prismaMock = {
  activitySession: {
    create: vi.fn(),
    update: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(),
    findUnique: vi.fn(),
  },
};
```

beforeEach에 reset 추가:

```ts
beforeEach(() => {
  _resetForTests();
  prismaMock.activitySession.create.mockReset();
  prismaMock.activitySession.update.mockReset();
  prismaMock.activitySession.findMany.mockReset();
  prismaMock.activitySession.updateMany.mockReset();
  prismaMock.activitySession.findUnique.mockReset();
});
```

- [ ] **Step 5: 테스트 실행**

Run:
```bash
pnpm --filter @campfire/api test -- activity-session.test
```

Expected: PASS. 9개 테스트 통과.

- [ ] **Step 6: presence-handler step 2 다시 수정**

이제 closeAllForUser 사용 가능. `apps/api/src/socket/presence-handler.ts` import에서 closeSession 제거하고 closeAllForUser 추가:

```ts
import { closeAllForUser } from '../lib/activity-session.js';
```

(openSession도 직접 안 쓰니 제거)

`user:status:update` 핸들러에서 io.emit 직전에 추가:

```ts
    // IDLE/DND/INVISIBLE로 전환되면 모든 열린 활동 세션 종료
    try {
      if (presence.status === 'IDLE' || presence.status === 'DND' || presence.status === 'INVISIBLE') {
        await closeAllForUser(socket.user.id);
      }
    } catch (err) {
      console.error('[activity-session] status transition close failed:', err);
    }
```

주의: ONLINE으로 복귀 시 활동 세션 재시작은 chat-handler의 `chat:channel:join`이 처리. 사용자가 IDLE → ONLINE 복귀 후 채널 클릭 → join → recordChannelEnter. 만약 이미 채널에 join된 상태 (페이지 새로고침 없이 IDLE→ONLINE)면 다음 채널 join 또는 다음 channel:join:batch까지 세션 시작 안 됨. **결정: 이 케이스를 위해 user:status:update에서 ONLINE 전환 시에도 직전 채널의 클래스로 세션 재시작 필요. 단, presence-handler는 현재 클래스 정보를 가지지 않음.**

대안: 클라이언트가 ONLINE 복귀 시 현재 selectedChannelId를 재차 `chat:channel:join` emit하도록 useAutoIdle에서 처리 (Task 7에서). 이게 더 깔끔.

→ presence-handler는 close만 처리. open은 chat-handler가 책임.

- [ ] **Step 7: disconnect 핸들러 확장**

`socket.on('disconnect', () => { ... })` 핸들러 내, `if (userSockets.length === 0)` 블록 안에 추가:

```ts
      // 마지막 소켓 disconnect — 모든 활동 세션 close
      void closeAllForUser(userId).catch((err) => {
        console.error('[activity-session] disconnect close failed:', err);
      });
```

- [ ] **Step 8: typecheck + test**

Run:
```bash
pnpm --filter @campfire/api typecheck
pnpm --filter @campfire/api test
```

Expected: error 0건, 모든 테스트 PASS.

- [ ] **Step 9: 커밋**

```bash
git add apps/api/src/lib/activity-session.ts apps/api/src/lib/activity-session.test.ts apps/api/src/socket/presence-handler.ts
git commit -m "feat(api): activity session close on status/disconnect

- closeAllForUser: 강제 close (IDLE/DND/INVISIBLE 전환 시)
- presence-handler: 비활성 status로 전환 시 모든 세션 close
- disconnect: 마지막 소켓 끊김 시 모든 세션 close"
```

---

## Task 7: useAutoIdle hook + 테스트

**Files:**
- Create: `apps/web/src/hooks/useAutoIdle.ts`
- Create: `apps/web/src/hooks/useAutoIdle.test.ts`

- [ ] **Step 1: 테스트 파일 작성**

`apps/web/src/hooks/useAutoIdle.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutoIdle } from './useAutoIdle';

describe('useAutoIdle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('5분 무활동 시 onIdle 호출', () => {
    const onIdle = vi.fn();
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive }));

    act(() => {
      vi.advanceTimersByTime(5 * 60 * 1000 + 100);
    });
    expect(onIdle).toHaveBeenCalledOnce();
    expect(onActive).not.toHaveBeenCalled();
  });

  it('5분 내 활동 발생하면 onIdle 호출 안 함', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive: vi.fn() }));

    act(() => {
      vi.advanceTimersByTime(4 * 60 * 1000);
      window.dispatchEvent(new MouseEvent('mousemove'));
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('IDLE 상태에서 활동 발생 시 onActive 호출', () => {
    const onIdle = vi.fn();
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'idle', onIdle, onActive }));

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    });
    expect(onActive).toHaveBeenCalledOnce();
  });

  it('throttle: 1초 내 여러 mousemove → onActive 1회', () => {
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'idle', onIdle: vi.fn(), onActive }));

    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove'));
      vi.advanceTimersByTime(100);
      window.dispatchEvent(new MouseEvent('mousemove'));
      vi.advanceTimersByTime(100);
      window.dispatchEvent(new MouseEvent('mousemove'));
    });
    expect(onActive).toHaveBeenCalledOnce();
  });

  it('DND 상태면 onIdle 호출 안 함', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'dnd', onIdle, onActive: vi.fn() }));

    act(() => {
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('INVISIBLE 상태면 onIdle 호출 안 함', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'invisible', onIdle, onActive: vi.fn() }));

    act(() => {
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('visibilitychange hidden → 5분 후 onIdle 호출', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive: vi.fn() }));

    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(5 * 60 * 1000 + 100);
    });
    expect(onIdle).toHaveBeenCalledOnce();
  });

  it('visibilitychange visible 시 lastActivityAt 갱신', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive: vi.fn() }));

    act(() => {
      // 4분 경과
      vi.advanceTimersByTime(4 * 60 * 1000);
      // visible 복귀
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
      // 추가 4분 — 총 8분이지만 visible 복귀로 lastActivityAt 갱신되어 5분 안 됨
      vi.advanceTimersByTime(4 * 60 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 테스트 실행 (실패 확인)**

Run:
```bash
pnpm --filter @campfire/web test -- useAutoIdle.test
```

Expected: FAIL — module not found.

- [ ] **Step 3: useAutoIdle hook 구현**

`apps/web/src/hooks/useAutoIdle.ts`:

```ts
'use client';

import { useEffect, useRef } from 'react';

const IDLE_THRESHOLD_MS = 5 * 60 * 1000; // 5분
const THROTTLE_MS = 1000; // 활동 이벤트 throttle

interface UseAutoIdleOptions {
  /** 현재 사용자 status — 'online'/'idle'/'dnd'/'invisible' (lowercase) */
  currentStatus: string;
  /** 5분 무활동 시 호출 (ONLINE → IDLE 전환) */
  onIdle: () => void;
  /** 활동 감지 시 호출 (IDLE → ONLINE 전환). IDLE 상태일 때만 실제 emit해야 함 */
  onActive: () => void;
}

/**
 * 자동 IDLE 전환 hook.
 * - mouse/keyboard/touch/scroll throttled 1초 + visibilitychange listener
 * - 5분 무활동 시 onIdle
 * - 활동 시 onActive (status가 idle인 경우에만 실제 effect)
 * - DND/INVISIBLE은 사용자 명시 설정 — 자동 전환 차단
 */
export function useAutoIdle({ currentStatus, onIdle, onActive }: UseAutoIdleOptions): void {
  const lastActivityAtRef = useRef<number>(Date.now());
  const lastEmitAtRef = useRef<number>(0);
  const statusRef = useRef(currentStatus);
  statusRef.current = currentStatus;
  const onIdleRef = useRef(onIdle);
  onIdleRef.current = onIdle;
  const onActiveRef = useRef(onActive);
  onActiveRef.current = onActive;

  useEffect(() => {
    // 활동 이벤트 핸들러 (throttled)
    function handleActivity(): void {
      const now = Date.now();
      lastActivityAtRef.current = now;

      // IDLE 상태이고, throttle 윈도우 밖이면 onActive 호출
      if (statusRef.current === 'idle' && now - lastEmitAtRef.current >= THROTTLE_MS) {
        lastEmitAtRef.current = now;
        onActiveRef.current();
      }
    }

    // visibilitychange — visible 복귀 시 활동 시각 갱신
    function handleVisibility(): void {
      if (!document.hidden) {
        lastActivityAtRef.current = Date.now();
      }
    }

    const events = ['mousemove', 'keydown', 'touchstart', 'scroll'] as const;
    for (const e of events) window.addEventListener(e, handleActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);

    // idle 타이머 — 매 30초마다 체크
    const interval = setInterval(() => {
      const status = statusRef.current;
      // DND / INVISIBLE은 사용자 의도 — 자동 전환 차단
      if (status === 'dnd' || status === 'invisible') return;
      // 이미 IDLE이면 추가 호출 불필요
      if (status === 'idle') return;
      // 5분 무활동 체크
      if (Date.now() - lastActivityAtRef.current >= IDLE_THRESHOLD_MS) {
        onIdleRef.current();
      }
    }, 30 * 1000);

    return () => {
      for (const e of events) window.removeEventListener(e, handleActivity);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(interval);
    };
  }, []);
}
```

- [ ] **Step 4: 테스트 재실행**

Run:
```bash
pnpm --filter @campfire/web test -- useAutoIdle.test
```

Expected: PASS. 단, `setInterval`로 30초마다 체크하는 구조라 5분 임계값 테스트의 정확도가 약간 다를 수 있음. 테스트는 `vi.advanceTimersByTime(5 * 60 * 1000 + 100)`로 충분히 진행시키므로 안전.

만약 visibilitychange hidden 테스트가 실패하면, useAutoIdle 내부에서 hidden 시 lastActivityAt을 갱신하지 않는 게 의도. 테스트 expectation 확인.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/hooks/useAutoIdle.ts apps/web/src/hooks/useAutoIdle.test.ts
git commit -m "feat(web): useAutoIdle hook — 5min inactivity → IDLE auto-transition"
```

---

## Task 8: AppShell.tsx에 useAutoIdle 마운트

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: import 추가**

`apps/web/src/components/layout/AppShell.tsx` import 영역 (다른 hook들 근처)에 추가:

```ts
import { useAutoIdle } from '@/hooks/useAutoIdle';
```

- [ ] **Step 2: 사용자 status 조회 + hook 마운트**

기존 `useEffect`로 `user-status-change` 리스닝하는 곳 (line ~84) 직후에 추가. 이 hook은 일관성 위해 socket 관련 useEffect 다음에 배치:

```ts
  // 자동 IDLE 전환 (5분 무활동) — Phase 1 activity tracking
  // 현재 사용자의 status를 알아야 DND/INVISIBLE 시 자동 전환 차단 가능
  // session.user.status는 NextAuth session에 포함되지 않으므로 별도 state로 관리하거나
  // /api/v1/users/me 호출이 필요. 간단히 보면, useAutoIdle는 lowercase 'online'/'idle'/'dnd'/'invisible'을 받음.
  // Sidebar.tsx에 이미 userStatus state가 있고 'user-status-change' CustomEvent로 동기화됨.
  // AppShell에선 mock으로 'online' 기본값 사용 + status 변경을 listen해서 동기화 가능.
  // → 별도 useState로 currentUserStatus를 관리하자.
  const [currentUserStatus, setCurrentUserStatus] = useState<string>('online');
  useEffect(() => {
    function syncStatus(e: Event): void {
      const detail = (e as CustomEvent).detail;
      if (typeof detail?.status === 'string') {
        setCurrentUserStatus(detail.status.toLowerCase());
      }
    }
    window.addEventListener('user-status-change', syncStatus);
    return () => window.removeEventListener('user-status-change', syncStatus);
  }, []);
  // 초기 status 로드 — /api/v1/users/me
  useEffect(() => {
    fetch('/api/v1/users/me').then((r) => r.json()).then((data) => {
      if (data?.data?.user?.status) {
        setCurrentUserStatus(String(data.data.user.status).toLowerCase());
      }
    }).catch(() => {});
  }, []);

  useAutoIdle({
    currentStatus: currentUserStatus,
    onIdle: () => {
      // 자동 IDLE: 서버에 status 변경 통보. 클라이언트 state는 user-status-change CustomEvent에 의해 동기화됨.
      window.dispatchEvent(new CustomEvent('user-status-change', { detail: { status: 'IDLE' } }));
      // 서버에도 PATCH (Sidebar의 handleStatusChange와 동일 패턴)
      fetch('/api/v1/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'IDLE' }),
      }).catch(() => {});
    },
    onActive: () => {
      window.dispatchEvent(new CustomEvent('user-status-change', { detail: { status: 'ONLINE' } }));
      fetch('/api/v1/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'ONLINE' }),
      }).catch(() => {});
    },
  });
```

- [ ] **Step 3: lint + typecheck**

Run:
```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```

Expected: error 0건. 만약 lint에서 `no-restricted-syntax` (process.env 직접 참조 등) 위반 시 fix. 위 코드엔 process.env 직접 참조 없으므로 안전.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(web): mount useAutoIdle in AppShell — auto IDLE transition wired

- 5min inactivity → status: IDLE (CustomEvent + PATCH)
- IDLE 상태에서 활동 → status: ONLINE 복귀
- Sidebar의 user-status-change CustomEvent와 동기화"
```

---

## Task 9: GET /api/v1/classes/[classId]/activity endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/activity/route.ts`

- [ ] **Step 1: route 파일 작성**

`apps/web/src/app/api/v1/classes/[classId]/activity/route.ts`:

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

export const GET = withErrorHandler(async (_req: Request, { params }: Ctx) => {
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

  // 클래스의 모든 enrollment + user info
  const enrollments = await prisma.enrollment.findMany({
    where: { classId },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          avatarUrl: true,
          status: true,
          statusMessage: true,
          statusEmoji: true,
        },
      },
    },
  });

  // KST 오늘 00:00 ~ now 범위의 ActivitySession 모두 조회
  const kstNow = new Date();
  // KST start of day = UTC + 9 시간 offset. 단순화: KST 00:00을 UTC로 환산.
  const kstOffsetMs = 9 * 60 * 60 * 1000;
  const kstNowMs = kstNow.getTime() + kstOffsetMs;
  const kstStartOfDayMs = Math.floor(kstNowMs / (24 * 60 * 60 * 1000)) * (24 * 60 * 60 * 1000);
  const startOfDayUtc = new Date(kstStartOfDayMs - kstOffsetMs);

  const sessions = await prisma.activitySession.findMany({
    where: {
      classId,
      startedAt: { gte: startOfDayUtc },
    },
    orderBy: { startedAt: 'asc' },
  });

  // userId별로 집계
  const byUser = new Map<string, {
    firstEnteredAt: Date | null;
    activeMs: number;
    lastActivityAt: Date | null;
  }>();

  const nowMs = Date.now();
  for (const s of sessions) {
    const acc = byUser.get(s.userId) ?? { firstEnteredAt: null, activeMs: 0, lastActivityAt: null };
    if (!acc.firstEnteredAt || s.startedAt < acc.firstEnteredAt) {
      acc.firstEnteredAt = s.startedAt;
    }
    if (!acc.lastActivityAt || s.startedAt > acc.lastActivityAt) {
      acc.lastActivityAt = s.startedAt;
    }
    const endMs = s.endedAt ? s.endedAt.getTime() : nowMs;
    acc.activeMs += Math.max(0, endMs - s.startedAt.getTime());
    byUser.set(s.userId, acc);
  }

  // 응답 — Phase 1 spec 정렬: idle > online > dnd > offline, 같은 status 내 name 가나다순.
  // 정렬은 클라이언트가 처리 (Task 10 _lib). API는 unordered 반환.
  const members = enrollments.map((e) => {
    const stats = byUser.get(e.user.id) ?? { firstEnteredAt: null, activeMs: 0, lastActivityAt: null };
    return {
      userId: e.user.id,
      name: e.user.name,
      avatarUrl: e.user.avatarUrl,
      role: e.role,
      status: e.user.status.toLowerCase() as 'online' | 'idle' | 'dnd' | 'offline',
      statusMessage: e.user.statusMessage,
      statusEmoji: e.user.statusEmoji,
      firstEnteredAt: stats.firstEnteredAt?.toISOString() ?? null,
      activeMs: stats.activeMs,
      lastActivityAt: stats.lastActivityAt?.toISOString() ?? null,
    };
  });

  return NextResponse.json({ data: { members } });
});
```

주의: User.status는 DB에 `ONLINE | IDLE | DND | INVISIBLE`로 저장됨. 응답에선 lowercase. INVISIBLE은 'offline'으로 매핑해야 하지만 spec에선 자기 자신 표시 외에 visible. 이 API는 management+가 보는 대시보드라 INVISIBLE도 그대로 'invisible'을 외부로 노출하면 사용자 의도와 충돌. **결정: API 응답에서 INVISIBLE → 'offline'으로 매핑 (사용자 의도 존중).**

위 코드 수정:

```ts
function mapStatus(dbStatus: string): 'online' | 'idle' | 'dnd' | 'offline' {
  const lower = dbStatus.toLowerCase();
  if (lower === 'invisible') return 'offline';
  if (lower === 'online' || lower === 'idle' || lower === 'dnd') return lower;
  return 'offline';
}
```

`members` map 내 `status: e.user.status.toLowerCase()...` 줄을 다음으로 교체:

```ts
      status: mapStatus(e.user.status),
```

그리고 `statusMessage`/`statusEmoji`도 INVISIBLE이면 숨김:

```ts
      statusMessage: e.user.status === 'INVISIBLE' ? null : e.user.statusMessage,
      statusEmoji: e.user.status === 'INVISIBLE' ? null : e.user.statusEmoji,
```

- [ ] **Step 2: typecheck + lint**

Run:
```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```

Expected: error 0건.

- [ ] **Step 3: 수동 검증 (선택)**

로컬 dev 서버 띄운 상태에서:
```bash
curl -b "<session-cookie>" http://localhost:3000/api/v1/classes/cls-backend-5/activity | jq
```

Expected: `{ data: { members: [...] } }` 형식. enrollments 있는 모든 멤버 반환.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/app/api/v1/classes/[classId]/activity/route.ts
git commit -m "feat(web): GET /api/v1/classes/[id]/activity — dashboard payload

- management+ 권한 가드
- 클래스 멤버 + 오늘(KST) ActivitySession 집계
- INVISIBLE은 offline으로 매핑 (사용자 의도 존중)"
```

---

## Task 10: ClassActivityTab/_lib.ts + 테스트

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab/_lib.ts`
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab/_lib.test.ts`

- [ ] **Step 1: 테스트 파일 작성**

`apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab/_lib.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { sortMembers, formatDuration, formatRelativeTime, formatKstHmm } from './_lib';
import type { ActivityMemberDto } from '@campfire/shared';

const baseMember: Omit<ActivityMemberDto, 'name' | 'status'> = {
  userId: 'u',
  avatarUrl: null,
  role: 'STUDENT',
  statusMessage: null,
  statusEmoji: null,
  firstEnteredAt: null,
  activeMs: 0,
  lastActivityAt: null,
};

describe('sortMembers', () => {
  it('정렬: idle > online > dnd > offline', () => {
    const members: ActivityMemberDto[] = [
      { ...baseMember, userId: 'a', name: '가', status: 'offline' },
      { ...baseMember, userId: 'b', name: '나', status: 'idle' },
      { ...baseMember, userId: 'c', name: '다', status: 'online' },
      { ...baseMember, userId: 'd', name: '라', status: 'dnd' },
    ];
    const sorted = sortMembers(members);
    expect(sorted.map((m) => m.status)).toEqual(['idle', 'online', 'dnd', 'offline']);
  });

  it('같은 status 내 name 가나다순', () => {
    const members: ActivityMemberDto[] = [
      { ...baseMember, userId: 'a', name: '나', status: 'online' },
      { ...baseMember, userId: 'b', name: '가', status: 'online' },
      { ...baseMember, userId: 'c', name: '다', status: 'online' },
    ];
    const sorted = sortMembers(members);
    expect(sorted.map((m) => m.name)).toEqual(['가', '나', '다']);
  });
});

describe('formatDuration', () => {
  it('0ms → "0m"', () => {
    expect(formatDuration(0)).toBe('0m');
  });
  it('59초 → "0m"', () => {
    expect(formatDuration(59_000)).toBe('0m');
  });
  it('1분 → "1m"', () => {
    expect(formatDuration(60_000)).toBe('1m');
  });
  it('1시간 → "1h 0m"', () => {
    expect(formatDuration(60 * 60_000)).toBe('1h 0m');
  });
  it('2시간 34분 → "2h 34m"', () => {
    expect(formatDuration((2 * 60 + 34) * 60_000)).toBe('2h 34m');
  });
});

describe('formatRelativeTime', () => {
  it('1초 미만 → "방금"', () => {
    const now = new Date('2026-05-12T12:00:00Z');
    expect(formatRelativeTime(now.toISOString(), now)).toBe('방금');
  });
  it('59초 전 → "방금"', () => {
    const now = new Date('2026-05-12T12:00:00Z');
    const ago = new Date(now.getTime() - 59_000).toISOString();
    expect(formatRelativeTime(ago, now)).toBe('방금');
  });
  it('5분 전 → "5분 전"', () => {
    const now = new Date('2026-05-12T12:00:00Z');
    const ago = new Date(now.getTime() - 5 * 60_000).toISOString();
    expect(formatRelativeTime(ago, now)).toBe('5분 전');
  });
  it('3시간 전 → "3시간 전"', () => {
    const now = new Date('2026-05-12T12:00:00Z');
    const ago = new Date(now.getTime() - 3 * 60 * 60_000).toISOString();
    expect(formatRelativeTime(ago, now)).toBe('3시간 전');
  });
  it('null 입력 → "-"', () => {
    const now = new Date();
    expect(formatRelativeTime(null, now)).toBe('-');
  });
});

describe('formatKstHmm', () => {
  it('UTC 02:42 → KST 11:42', () => {
    expect(formatKstHmm('2026-05-12T02:42:00Z')).toBe('11:42');
  });
  it('null → "-"', () => {
    expect(formatKstHmm(null)).toBe('-');
  });
});
```

- [ ] **Step 2: 테스트 실행 (실패 확인)**

Run:
```bash
pnpm --filter @campfire/web test -- ClassActivityTab/_lib.test
```

Expected: FAIL — module not found.

- [ ] **Step 3: _lib.ts 구현**

`apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab/_lib.ts`:

```ts
import type { ActivityMemberDto } from '@campfire/shared';

const STATUS_ORDER: Record<ActivityMemberDto['status'], number> = {
  idle: 0,
  online: 1,
  dnd: 2,
  offline: 3,
};

/**
 * TA가 신경 써야 할 순서대로 정렬.
 * idle > online > dnd > offline. 같은 status 내에선 이름 가나다순.
 */
export function sortMembers(members: ActivityMemberDto[]): ActivityMemberDto[] {
  return [...members].sort((a, b) => {
    const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name, 'ko');
  });
}

/**
 * 누적 활동 시간 ms → "Xh Ym" 또는 "Ym".
 * 1분 미만은 "0m".
 */
export function formatDuration(ms: number): string {
  if (ms < 60_000) return '0m';
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

/**
 * ISO 시각 → 상대 시간 한글 표현.
 * "방금" / "X분 전" / "X시간 전" / "오늘 HH:mm" / "어제 HH:mm" / "M/D HH:mm".
 * Phase 1에선 간단히 분/시간 단위만.
 */
export function formatRelativeTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '-';
  const then = new Date(iso);
  const diffMs = now.getTime() - then.getTime();
  if (diffMs < 60_000) return '방금';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  return `${hours}시간 전`;
}

/**
 * ISO 시각 → KST 기준 "HH:mm" 표현.
 * 오늘 첫 진입 시각 표시에 사용.
 */
export function formatKstHmm(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mm = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}
```

- [ ] **Step 4: 테스트 재실행**

Run:
```bash
pnpm --filter @campfire/web test -- ClassActivityTab/_lib.test
```

Expected: PASS. 모든 테스트 통과.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab/_lib.ts apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab/_lib.test.ts
git commit -m "feat(web): ClassActivityTab _lib — sort + format helpers"
```

---

## Task 11: ClassActivityTab.tsx 컴포넌트

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx`

- [ ] **Step 1: 컴포넌트 구현**

`apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx`:

```tsx
'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import type { ActivityMemberDto } from '@campfire/shared';
import { Avatar } from '@/components/ui/Avatar';
import { useSocketContext } from '@/features/chat/contexts/SocketContext';
import { sortMembers, formatDuration, formatRelativeTime, formatKstHmm } from './ClassActivityTab/_lib';

const STATUS_COLOR: Record<ActivityMemberDto['status'], string> = {
  online: 'bg-green-500',
  idle: 'bg-yellow-500',
  dnd: 'bg-red-500',
  offline: 'bg-zinc-500',
};

const STATUS_LABEL: Record<ActivityMemberDto['status'], string> = {
  online: '온라인',
  idle: '자리비움',
  dnd: '방해금지',
  offline: '오프라인',
};

const ROLE_LABEL: Record<ActivityMemberDto['role'], string> = {
  INSTRUCTOR: '강사',
  ASSISTANT: '보조강사',
  MANAGER: '매니저',
  MENTOR: '멘토',
  STUDENT: '학생',
};

interface Props {
  classId: string;
}

export function ClassActivityTab({ classId }: Props): JSX.Element {
  const [members, setMembers] = useState<ActivityMemberDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const membersRef = useRef<ActivityMemberDto[] | null>(null);
  membersRef.current = members;

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/classes/${classId}/activity`);
      if (!res.ok) {
        setError(`로드 실패 (${res.status})`);
        return;
      }
      const json = await res.json();
      setMembers(json.data.members);
      setError(null);
    } catch {
      setError('네트워크 오류');
    }
  }, [classId]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // 30초마다 refresh (누적시간 sync)
  useEffect(() => {
    const interval = setInterval(() => { void fetchData(); }, 30 * 1000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // 1초마다 now 갱신 — 현재 active한 사용자의 누적시간 보간 표시
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // socket presence:update 구독 — 실시간 상태/메시지/이모지 반영
  // SocketContext 사용. 없는 환경(테스트 등)은 graceful fallback.
  // SocketContext API에 따라 수정 필요할 수 있음 — apps/web/src/features/chat/hooks/useSocket의 export.
  // 단순화: window 'presence:update' CustomEvent를 구독 (chat-handler가 디스패치하도록 하거나, useSocket이 dispatch함).
  // 현재 코드베이스엔 user-status-change CustomEvent만 있으므로, 이 fetch 30s polling으로 충분.

  if (error) {
    return <div className="p-4 text-sm text-red-400">{error}</div>;
  }
  if (members === null) {
    return (
      <div className="flex items-center justify-center p-12 text-zinc-500">
        <Loader2 className="mr-2 animate-spin" size={16} /> 불러오는 중...
      </div>
    );
  }
  if (members.length === 0) {
    return <div className="p-4 text-sm text-zinc-400">수강생이 아직 없습니다.</div>;
  }

  const sorted = sortMembers(members);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-white">수강생 현황</h3>
        <p className="mt-1 text-xs text-zinc-400">
          오늘 (KST) 기준 활동 통계. 30초마다 자동 갱신됩니다.
        </p>
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {sorted.map((m) => {
          // 현재 active한 사용자는 누적 시간을 1초마다 보간
          const interpolatedActiveMs = m.status !== 'offline' && m.lastActivityAt
            ? m.activeMs + Math.max(0, now.getTime() - new Date(m.lastActivityAt).getTime())
            : m.activeMs;

          return (
            <li
              key={m.userId}
              className="flex items-center gap-3 rounded-lg border border-[#202225] bg-[#2c2e35] p-3"
            >
              <div className="relative">
                <Avatar name={m.name} avatarUrl={m.avatarUrl ?? null} size={36} />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#2c2e35] ${STATUS_COLOR[m.status]}`}
                  aria-label={STATUS_LABEL[m.status]}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-white">{m.name}</span>
                  <span className="rounded bg-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-300">
                    {ROLE_LABEL[m.role]}
                  </span>
                </div>
                {m.statusMessage && (
                  <div className="mt-0.5 truncate text-xs text-zinc-400">
                    {m.statusEmoji ? `${m.statusEmoji} ` : ''}{m.statusMessage}
                  </div>
                )}
                <div className="mt-1 flex gap-3 text-[11px] text-zinc-500">
                  <span title="오늘 누적 활동">⌛ {formatDuration(interpolatedActiveMs)}</span>
                  <span title="오늘 첫 진입">▶ {formatKstHmm(m.firstEnteredAt)}</span>
                  <span title="마지막 활동">⏱ {formatRelativeTime(m.lastActivityAt, now)}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
```

주의: 위 코드의 `useSocketContext` import는 unused — 제거하거나 실제 사용 시 추가. 일단 polling만으로 단순화하고 unused import는 제거:

```tsx
// 제거: import { useSocketContext } from '@/features/chat/contexts/SocketContext';
```

또한 `JSX.Element` 타입은 강제 import 필요 — Next.js 15 React 18에선 자동 import 가능. 만약 typecheck 실패하면 명시적으로:

```tsx
import type { JSX } from 'react';
```

또는 return type 생략 (`export function ClassActivityTab({ classId }: Props) {`).

- [ ] **Step 2: typecheck + lint**

Run:
```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```

Expected: error 0건.

만약 `Avatar` 컴포넌트의 props 형태가 다르면 (e.g. `size`가 없거나 `avatarUrl`이 다른 이름) 실제 컴포넌트 시그니처에 맞춰 조정. Sidebar 등 다른 사용처 참고.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx
git commit -m "feat(web): ClassActivityTab — TA 실시간 수강생 현황 그리드"
```

---

## Task 12: ClassSettingsModal TAB_IDS + wire

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/_lib.ts`
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx`

- [ ] **Step 1: TAB_IDS 확장**

`apps/web/src/components/ui/ClassSettingsModal/_lib.ts` 18번 줄을 다음으로 교체:

```ts
export const TAB_IDS = ['general', 'members', 'groups', 'announcements', 'daily-popup', 'auto-messages', 'activity', 'color'] as const;
```

TAB_LABELS에 추가:

```ts
export const TAB_LABELS: Record<TabId, string> = {
  general: '일반',
  members: '멤버',
  groups: '그룹',
  announcements: '공지 채널',
  'daily-popup': '데일리 팝업',
  'auto-messages': '자동 메시지',
  activity: '수강생 현황',
  color: '클래스 색상',
};
```

- [ ] **Step 2: ClassSettingsModal에서 import + 렌더**

`apps/web/src/components/ui/ClassSettingsModal.tsx` import 추가 (다른 tab import 근처):

```tsx
import { ClassActivityTab } from './ClassSettingsModal/tabs/ClassActivityTab';
```

main 영역의 tab 분기에 추가 (`{tab === 'auto-messages' && ...}` 다음, `{tab === 'color' && ...}` 직전):

```tsx
            {tab === 'activity' && <ClassActivityTab classId={classId} />}
```

- [ ] **Step 3: typecheck + lint**

Run:
```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```

Expected: error 0건.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/components/ui/ClassSettingsModal.tsx apps/web/src/components/ui/ClassSettingsModal/_lib.ts
git commit -m "feat(web): wire 수강생 현황 탭 in ClassSettingsModal"
```

---

## Task 13: 전체 verify + 운영 검증 절차

**Files:**
- 없음 (검증 및 배포)

- [ ] **Step 1: 전체 verify**

Run:
```bash
pnpm verify
```

Expected: lint + typecheck + test 모두 exit 0. 단, 기존 ECONNREFUSED 통합 테스트는 dev 서버 미기동 상태에서 fail함 — 무시 가능.

만약 새 코드에서 typecheck/lint 실패하면 fix.

- [ ] **Step 2: 로컬 dev 서버 기동 + 수동 검증**

```bash
# 별 터미널 1
pnpm --filter @campfire/api dev > /tmp/api.log 2>&1 &

# 별 터미널 2
pnpm --filter @campfire/web dev > /tmp/web.log 2>&1 &
```

기동 후 약 15초 대기, 두 로그에 'listening'/'Ready' 확인:

```bash
grep -E 'listening|Ready' /tmp/api.log /tmp/web.log
```

- [ ] **Step 3: 시나리오 1 — 자동 IDLE 전환**

브라우저로 http://localhost:3000 접속 → 로그인 → 클래스 진입.
DB 쿼리:

```bash
docker exec campfire-postgres psql -U campfire -d campfire -c \
  "SELECT id, user_id, class_id, started_at, ended_at FROM activity_sessions ORDER BY started_at DESC LIMIT 3;"
```

Expected: 가장 최근 row의 `ended_at`이 NULL (현재 active).

브라우저 탭 그대로 두고 5분 대기 → status 자리비움으로 자동 전환 확인 (사이드바 본인 아바타).

DB 재쿼리: 직전 row의 `ended_at`이 채워져있고 `duration_ms` 약 300_000 (5분 ± 30초).

- [ ] **Step 4: 시나리오 2 — 활동 재개로 ONLINE 복귀**

브라우저로 돌아가 마우스 흔들기 → 사이드바 본인 아바타가 즉시 ONLINE (녹색)으로 복귀.

DB 쿼리: 새로운 `ended_at=NULL` row가 추가되어 있어야 함.

- [ ] **Step 5: 시나리오 3 — TA 대시보드 진입**

management+ 권한 있는 계정으로 클래스 설정 → "수강생 현황" 탭 클릭.
Expected:
- 멤버 그리드 정상 노출
- 본인은 ONLINE (녹색 dot)
- 5분 전 IDLE 했던 다른 사용자가 있으면 IDLE 상태 (노란 dot) + 누적시간 표시
- "오늘 첫 진입" / "마지막 활동" 표시 정상

- [ ] **Step 6: 서버 종료**

```bash
pkill -f 'pnpm --filter @campfire/api dev'
pkill -f 'pnpm --filter @campfire/web dev'
```

- [ ] **Step 7: PR 생성**

```bash
git push -u origin feature/activity-tracking-phase1
gh pr create --title "feat: activity tracking Phase 1 — Auto-IDLE + ActivitySession + TA 대시보드" --body "$(cat <<'EOF'
## Summary
- 자동 IDLE 전환 hook (5분 무활동) — apps/web/src/hooks/useAutoIdle.ts
- ActivitySession (B 라이프사이클) — apps/api/src/lib/activity-session.ts
- 클래스 설정 모달에 "수강생 현황" 탭 (8번째)
- management+ 권한, socket presence + 30초 polling

## Spec
docs/superpowers/specs/2026-05-12-activity-tracking-phase1-design.md

## Test plan
- [x] pnpm verify (lint + typecheck + test)
- [x] 로컬: 5분 무활동 → IDLE 자동 전환 확인
- [x] 로컬: 활동 재개 → ONLINE 즉시 복귀 확인
- [x] 로컬: management+로 대시보드 진입 → 그리드 정상
- [ ] 운영 배포 후 실 사용자 시나리오

## Next phases (별도 PR)
- Phase 2: ChannelDwellSession (채널별 머문시간)
- Phase 3: 집계 파이프라인 + 리포트 (누적 통계, 비디오/채팅 활동)
- Phase 4: 분석 대시보드 + 자동 알림

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 8: 머지 + 배포**

PR 머지 후:

```bash
git checkout main
git pull --ff-only
bash infra/deploy.sh 152.70.246.166
```

배포 완료 후:
- 운영 https://152.70.246.166 접속
- 본인 클래스에서 5분 대기 → 자동 IDLE 확인
- management+ 계정으로 "수강생 현황" 탭 진입 → 정상 노출 확인
- DB로 직접 검증:

```bash
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -c \
  "SELECT user_id, class_id, started_at, ended_at, duration_ms FROM activity_sessions ORDER BY started_at DESC LIMIT 5;"'
```

---

## Self-Review 결과

### 1. Spec coverage
| Spec 섹션 | Task |
|---|---|
| §3 아키텍처 (UseAutoIdle, activity-session, presence-handler 확장) | T7, T3, T6 |
| §4 데이터 모델 (ActivitySession + 인덱스) | T1 |
| §5 Auto-IDLE 로직 (5분, throttle, visibility) | T7 |
| §6 라이프사이클 (open/close/recordChannelEnter/orphan) | T3, T4, T5, T6 |
| §7 대시보드 UI (8번째 탭, 그리드, 정렬, 30초 polling) | T11, T12 |
| §8 API 계약 (GET activity, INVISIBLE→offline) | T9 |
| §9 Edge cases (멀티탭, 멀티클래스, 새로고침, 크래시) | T3 + T6 |
| §10 테스트 (unit + integration) | T3, T7, T10 + T13 수동 |
| §11 다음 phase 연결점 | 별도 task (Phase 2~4) |

### 2. Placeholder scan
- 없음. 모든 단계에 실제 코드/명령/expected output 포함.

### 3. Type consistency
- `ActivityMemberDto` (T2) → API 응답 (T9) → 컴포넌트 props (T10, T11) 모두 동일 type 사용.
- `recordChannelEnter`, `openSession`, `closeSession`, `closeAllForUser`, `cleanupOrphans` — 모두 lib 모듈 (T3, T6)에서 정의 후 T4~T6 호출 사이트와 일치.

### 4. 추가 발견 사항
- T8에서 `process.env` 직접 참조 없음 — lint 안전. (서버사이드 fetch는 client 코드라 process.env 사용 X)
- T9에서 KST 자정 계산: UTC offset 9시간으로 fixed (한국은 DST 없음).
- T11에서 `useSocketContext` import 제거 — polling만으로 v1 동작. 후속에서 socket 실시간 구독 추가 가능.

플랜 완성. 13개 task, 각 task는 TDD 흐름 (테스트 작성 → 실패 확인 → 구현 → 통과 → 커밋).
