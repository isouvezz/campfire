# Channel Dwell Tracking Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phase 1 ActivitySession 패턴을 채널 단위로 확장. ChannelDwellSession 테이블 + chat:channel:join hook + ClassActivityTab 멤버 카드 expand로 "오늘 어떤 채널에 얼마나 머물렀나" 노출.

**Architecture:** Phase 1과 동일한 ref-counted in-memory state 패턴. 새 모듈 `channel-dwell-session.ts`가 userId+channelId 단위로 라이프사이클 관리. chat-handler/presence-handler에 hook 추가. 새 API endpoint + 기존 ClassActivityTab의 카드 click expand.

**Tech Stack:** Next.js 15 App Router, Prisma 6, TypeScript strict, Socket.io 4.x, vitest, Tailwind, lucide-react.

**Spec reference:** `docs/superpowers/specs/2026-05-12-channel-dwell-tracking-phase2-design.md`

---

## File Structure

### 신규 파일

```
prisma/migrations/<timestamp>_add_channel_dwell_sessions/migration.sql

apps/api/src/lib/
├─ channel-dwell-session.ts                                # 채널 단위 라이프사이클 (activity-session 패턴 재사용)
└─ channel-dwell-session.test.ts

apps/web/src/app/api/v1/classes/[classId]/activity/members/[userId]/channels/
└─ route.ts                                                # GET — 사용자 오늘 채널별 dwell breakdown
```

### 수정 파일

```
prisma/schema.prisma                                       # ChannelDwellSession model + 3 reverse relations
apps/api/src/socket/chat-handler.ts                        # chat:channel:join hook 확장 (TEXT/ANNOUNCEMENT + channelDwell.recordChannelEnter)
apps/api/src/socket/presence-handler.ts                    # ChannelDwellSession.closeAllForUser 호출 추가
apps/api/src/server.ts                                     # ChannelDwellSession.cleanupOrphans 호출 추가
packages/shared/src/contracts/index.ts                     # ChannelDwellDto + MemberChannelDwellResponseDto
apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx  # 카드 click + expand + lazy fetch + 채널 리스트
```

---

## Task 순서

| # | Task | 의존성 |
|---|---|---|
| 1 | Prisma schema + migration (ChannelDwellSession) | — |
| 2 | Shared contracts (ChannelDwellDto, MemberChannelDwellResponseDto) | 1 |
| 3 | apps/api channel-dwell-session.ts 모듈 + 단위 테스트 | 1 |
| 4 | apps/api server.ts에서 channelDwell.cleanupOrphans 호출 | 3 |
| 5 | apps/api chat-handler.ts hook 확장 (TEXT/ANNOUNCEMENT만) | 3 |
| 6 | apps/api presence-handler.ts 확장 (channelDwell.closeAllForUser) | 3 |
| 7 | apps/web GET /api/v1/classes/[classId]/activity/members/[userId]/channels | 1, 2 |
| 8 | apps/web ClassActivityTab.tsx 카드 click + expand + lazy fetch | 7 |
| 9 | 전체 verify + 운영 검증 절차 | 1~8 |

---

## Task 1: Prisma schema + migration (ChannelDwellSession)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_channel_dwell_sessions/migration.sql` (자동 생성)

- [ ] **Step 1: User 모델에 reverse relation 추가**

`prisma/schema.prisma`의 `model User { ... }` 블록 내 relation 목록 끝 (`activitySessions ActivitySession[]` 다음 줄)에 추가:

```prisma
  channelDwellSessions ChannelDwellSession[]
```

- [ ] **Step 2: Class 모델에 reverse relation 추가**

`model Class { ... }` 블록 내 relation 목록 끝 (`activitySessions ActivitySession[]` 다음 줄)에 추가:

```prisma
  channelDwellSessions ChannelDwellSession[]
```

- [ ] **Step 3: Channel 모델에 reverse relation 추가**

`model Channel { ... }` 블록 내 relation 목록 끝에 추가:

```prisma
  channelDwellSessions ChannelDwellSession[]
```

- [ ] **Step 4: ChannelDwellSession 모델 추가**

`prisma/schema.prisma` 파일 끝 (마지막 모델 다음)에 추가:

```prisma
model ChannelDwellSession {
  id         String    @id @default(uuid())
  userId     String    @map("user_id")
  channelId  String    @map("channel_id")
  classId    String    @map("class_id")
  startedAt  DateTime  @map("started_at")
  endedAt    DateTime? @map("ended_at")
  durationMs Int?      @map("duration_ms")
  createdAt  DateTime  @default(now()) @map("created_at")

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)
  class   Class   @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@index([userId, channelId, startedAt])
  @@index([userId, classId, startedAt])
  @@index([classId, startedAt])
  @@index([endedAt])
  @@map("channel_dwell_sessions")
}
```

- [ ] **Step 5: prisma format 확인**

Run from `/private/tmp/activity-tracking-wt`:
```bash
pnpm prisma format
```
Expected: schema formatted, error 없음.

- [ ] **Step 6: 마이그레이션 생성**

로컬 postgres 동작 확인 (Homebrew 또는 docker 둘 중 하나).

Run:
```bash
pnpm prisma migrate dev --name add_channel_dwell_sessions
```

Expected: `prisma/migrations/<timestamp>_add_channel_dwell_sessions/migration.sql` 생성 + DB 적용. "Applied migration" 출력.

만약 drift 발생 시 Phase 1 task 1과 동일하게 `prisma migrate diff` + `prisma db execute` + `prisma migrate resolve --applied` 우회 사용 가능.

- [ ] **Step 7: 마이그레이션 SQL 확인**

생성된 migration.sql에 다음 내용 확인:
- `CREATE TABLE "channel_dwell_sessions" (...)` with 8 columns
- 3 foreign key constraints with CASCADE (user_id, channel_id, class_id)
- 4 indexes: `channel_dwell_sessions_user_id_channel_id_started_at_idx`, `channel_dwell_sessions_user_id_class_id_started_at_idx`, `channel_dwell_sessions_class_id_started_at_idx`, `channel_dwell_sessions_ended_at_idx`

- [ ] **Step 8: 커밋**

```bash
git add prisma/schema.prisma prisma/migrations/
git commit -m "feat(db): add ChannelDwellSession model + migration

Phase 2 of activity tracking. Records userId×channelId dwell intervals
(TEXT/ANNOUNCEMENT channels only)."
```

---

## Task 2: Shared contracts (ChannelDwellDto + MemberChannelDwellResponseDto)

**Files:**
- Modify: `packages/shared/src/contracts/index.ts`

- [ ] **Step 1: 타입 추가**

`packages/shared/src/contracts/index.ts` 파일 끝 (Phase 1 ActivityMemberDto / ClassActivityResponseDto 다음)에 추가:

```ts
// ── Channel dwell tracking (Phase 2) ─────────────────────
// spec: 2026-05-12-channel-dwell-tracking-phase2-design.md

export interface ChannelDwellDto {
  channelId: string;
  channelName: string;
  channelType: 'TEXT' | 'ANNOUNCEMENT';
  /** 오늘 (KST) 누적 dwell ms. 현재 열린 세션은 (now - startedAt) 포함. */
  durationMs: number;
  /** 가장 최근 startedAt. null = 오늘 활동 없음 (이 경우 응답에 미포함됨). */
  lastSeenAt: string | null;
}

export interface MemberChannelDwellResponseDto {
  data: { channels: ChannelDwellDto[] };
}
```

- [ ] **Step 2: typecheck**

Run:
```bash
pnpm --filter @campfire/shared typecheck
```
Expected: error 0건.

- [ ] **Step 3: 커밋**

```bash
git add packages/shared/src/contracts/index.ts
git commit -m "feat(shared): add ChannelDwellDto + MemberChannelDwellResponseDto"
```

---

## Task 3: apps/api channel-dwell-session.ts 모듈 + 테스트

**Files:**
- Create: `apps/api/src/lib/channel-dwell-session.ts`
- Create: `apps/api/src/lib/channel-dwell-session.test.ts`

- [ ] **Step 1: 테스트 파일 작성 (TDD)**

`apps/api/src/lib/channel-dwell-session.test.ts`:

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    channelDwellSession: {
      create: vi.fn(),
      update: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

vi.mock('./prisma.js', () => ({
  prisma: prismaMock,
}));

import {
  _resetForTests,
  openSession,
  closeSession,
  recordChannelEnter,
  closeAllForUser,
  cleanupOrphans,
  getOpenSessionKey,
} from './channel-dwell-session.js';

beforeEach(() => {
  _resetForTests();
  prismaMock.channelDwellSession.create.mockReset();
  prismaMock.channelDwellSession.update.mockReset();
  prismaMock.channelDwellSession.findUnique.mockReset();
  prismaMock.channelDwellSession.findMany.mockReset();
});

describe('openSession', () => {
  it('첫 호출 시 row 생성 + state 등록', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-1' });
    await openSession('user-1', 'ch-A', 'class-X');
    expect(prismaMock.channelDwellSession.create).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBe('dwell-1');
  });

  it('이미 열린 세션이면 ref count++, 새 row 생성 안 함', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-1' });
    await openSession('user-1', 'ch-A', 'class-X');
    await openSession('user-1', 'ch-A', 'class-X');
    expect(prismaMock.channelDwellSession.create).toHaveBeenCalledOnce();
  });

  it('DB INSERT 실패 시 state 변경 안 함', async () => {
    prismaMock.channelDwellSession.create.mockRejectedValueOnce(new Error('db down'));
    await expect(openSession('user-1', 'ch-A', 'class-X')).rejects.toThrow('db down');
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
  });
});

describe('closeSession', () => {
  it('단일 탭 close 시 UPDATE + state 제거', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-1' });
    const start = Date.now();
    vi.setSystemTime(start);
    await openSession('user-1', 'ch-A', 'class-X');

    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date(start) });
    vi.setSystemTime(start + 90_000);
    await closeSession('user-1', 'ch-A');

    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledWith({
      where: { id: 'dwell-1' },
      data: expect.objectContaining({ durationMs: 90_000 }),
    });
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
  });

  it('멀티탭: ref count 감소, row 유지', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-1' });
    await openSession('user-1', 'ch-A', 'class-X');
    await openSession('user-1', 'ch-A', 'class-X');

    await closeSession('user-1', 'ch-A');
    expect(prismaMock.channelDwellSession.update).not.toHaveBeenCalled();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBe('dwell-1');

    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });
    await closeSession('user-1', 'ch-A');
    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledOnce();
  });

  it('열린 세션 없을 때 close 호출은 no-op', async () => {
    await closeSession('user-1', 'ch-A');
    expect(prismaMock.channelDwellSession.update).not.toHaveBeenCalled();
  });
});

describe('recordChannelEnter', () => {
  it('첫 채널 진입 시 새 세션', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-A' });
    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    expect(prismaMock.channelDwellSession.create).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBe('dwell-A');
  });

  it('다른 채널 진입 시 이전 close + 새 open', async () => {
    prismaMock.channelDwellSession.create
      .mockResolvedValueOnce({ id: 'dwell-A' })
      .mockResolvedValueOnce({ id: 'dwell-B' });
    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });

    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    await recordChannelEnter('user-1', 'ch-B', 'class-X');

    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledOnce();
    expect(prismaMock.channelDwellSession.create).toHaveBeenCalledTimes(2);
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
    expect(getOpenSessionKey('user-1', 'ch-B')).toBe('dwell-B');
  });

  it('같은 채널 재진입 → no-op', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-A' });
    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    prismaMock.channelDwellSession.create.mockReset();

    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    expect(prismaMock.channelDwellSession.create).not.toHaveBeenCalled();
  });

  it('invariant: 한 사용자는 1개 채널만 active', async () => {
    prismaMock.channelDwellSession.create
      .mockResolvedValueOnce({ id: 'dwell-A' })
      .mockResolvedValueOnce({ id: 'dwell-B' })
      .mockResolvedValueOnce({ id: 'dwell-C' });
    prismaMock.channelDwellSession.findUnique
      .mockResolvedValueOnce({ startedAt: new Date() })
      .mockResolvedValueOnce({ startedAt: new Date() });

    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    await recordChannelEnter('user-1', 'ch-B', 'class-X');
    await recordChannelEnter('user-1', 'ch-C', 'class-X');

    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
    expect(getOpenSessionKey('user-1', 'ch-B')).toBeNull();
    expect(getOpenSessionKey('user-1', 'ch-C')).toBe('dwell-C');
  });
});

describe('closeAllForUser', () => {
  it('한 사용자의 모든 열린 채널 세션 close', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-A' });
    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });

    await openSession('user-1', 'ch-A', 'class-X');
    await closeAllForUser('user-1');

    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
  });

  it('다른 사용자의 세션은 건드리지 않음', async () => {
    prismaMock.channelDwellSession.create
      .mockResolvedValueOnce({ id: 'dwell-A' })
      .mockResolvedValueOnce({ id: 'dwell-B' });
    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });

    await openSession('user-1', 'ch-A', 'class-X');
    await openSession('user-2', 'ch-B', 'class-Y');

    await closeAllForUser('user-1');
    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
    expect(getOpenSessionKey('user-2', 'ch-B')).toBe('dwell-B');
  });

  it('열린 세션 없을 때 update 호출 없이 종료', async () => {
    await closeAllForUser('user-1');
    expect(prismaMock.channelDwellSession.update).not.toHaveBeenCalled();
  });
});

describe('cleanupOrphans', () => {
  it('endedAt=null row를 startedAt + min(24h, elapsed)로 close', async () => {
    const now = new Date('2026-05-12T12:00:00Z');
    vi.setSystemTime(now);

    const sixHoursAgo = new Date(now.getTime() - 6 * 60 * 60_000);
    const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60_000);

    prismaMock.channelDwellSession.findMany.mockResolvedValueOnce([
      { id: 'orphan-1', startedAt: sixHoursAgo },
      { id: 'orphan-2', startedAt: fortyEightHoursAgo },
    ]);
    prismaMock.channelDwellSession.update.mockResolvedValue({});

    await cleanupOrphans();

    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledTimes(2);
    const call1 = prismaMock.channelDwellSession.update.mock.calls[0]![0];
    expect(call1.data.durationMs).toBe(6 * 60 * 60_000);

    const call2 = prismaMock.channelDwellSession.update.mock.calls[1]![0];
    expect(call2.data.durationMs).toBe(24 * 60 * 60_000); // 24h cap
  });

  it('orphan 0개일 때 update 호출 없이 종료', async () => {
    prismaMock.channelDwellSession.findMany.mockResolvedValueOnce([]);
    await cleanupOrphans();
    expect(prismaMock.channelDwellSession.update).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 테스트 실행 (실패 확인)**

```bash
pnpm --filter @campfire/api test -- channel-dwell-session.test
```
Expected: FAIL — module not found.

- [ ] **Step 3: 구현 작성**

`apps/api/src/lib/channel-dwell-session.ts`:

```ts
import { prisma } from './prisma.js';

// NOTE: in-memory state assumes single api instance (Phase 1 spec §3).
// Multi-instance deployment requires Redis-backed state — out of scope for Phase 2.

// key = `${userId}:${channelId}`, value = { sessionId, refCount }
const openSessions = new Map<string, { sessionId: string; refCount: number }>();

function key(userId: string, channelId: string): string {
  return `${userId}:${channelId}`;
}

/** 테스트용 — 모듈 state 초기화. */
export function _resetForTests(): void {
  openSessions.clear();
}

/** 테스트용 — 열린 세션 id 조회 (없으면 null). */
export function getOpenSessionKey(userId: string, channelId: string): string | null {
  return openSessions.get(key(userId, channelId))?.sessionId ?? null;
}

/**
 * 채널 dwell 세션 시작 (또는 ref count++ for 멀티탭).
 */
export async function openSession(userId: string, channelId: string, classId: string): Promise<void> {
  const k = key(userId, channelId);
  const existing = openSessions.get(k);
  if (existing) {
    existing.refCount += 1;
    return;
  }

  const row = await prisma.channelDwellSession.create({
    data: { userId, channelId, classId, startedAt: new Date() },
    select: { id: true },
  });
  openSessions.set(k, { sessionId: row.id, refCount: 1 });
}

/**
 * 채널 dwell 세션 종료 (refCount > 1 → 감소만, refCount=1 → UPDATE + state 제거).
 */
export async function closeSession(userId: string, channelId: string): Promise<void> {
  const k = key(userId, channelId);
  const state = openSessions.get(k);
  if (!state) return;

  if (state.refCount > 1) {
    state.refCount -= 1;
    return;
  }

  const now = new Date();
  const startMs = await getSessionStartMs(state.sessionId, now);
  await prisma.channelDwellSession.update({
    where: { id: state.sessionId },
    data: { endedAt: now, durationMs: now.getTime() - startMs },
  });
  openSessions.delete(k);
}

async function getSessionStartMs(sessionId: string, fallback: Date): Promise<number> {
  const row = await prisma.channelDwellSession.findUnique({
    where: { id: sessionId },
    select: { startedAt: true },
  });
  return row?.startedAt.getTime() ?? fallback.getTime();
}

/**
 * 채널 진입 이벤트 처리:
 * - 같은 채널 이미 열려있음: no-op
 * - 다른 채널 열려있음 (같은 user): 이전 close + 새 open ("마지막 join wins")
 * - 열린 세션 없음: open
 */
export async function recordChannelEnter(userId: string, channelId: string, classId: string): Promise<void> {
  // 같은 채널 이미 열려있으면 no-op
  if (openSessions.has(key(userId, channelId))) return;

  // 다른 채널 열려있으면 close (사용자당 1 채널 invariant)
  const prefix = `${userId}:`;
  for (const [k, state] of openSessions.entries()) {
    if (k.startsWith(prefix)) {
      const now = new Date();
      const startMs = await getSessionStartMs(state.sessionId, now);
      await prisma.channelDwellSession.update({
        where: { id: state.sessionId },
        data: { endedAt: now, durationMs: now.getTime() - startMs },
      });
      openSessions.delete(k);
      break;
    }
  }

  // 새 채널 open
  const row = await prisma.channelDwellSession.create({
    data: { userId, channelId, classId, startedAt: new Date() },
    select: { id: true },
  });
  openSessions.set(key(userId, channelId), { sessionId: row.id, refCount: 1 });
}

/**
 * 사용자의 모든 열린 채널 세션 강제 close.
 * IDLE/DND/INVISIBLE 전환 또는 마지막 소켓 disconnect 시 호출.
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
    await prisma.channelDwellSession.update({
      where: { id: state.sessionId },
      data: { endedAt: now, durationMs: now.getTime() - startMs },
    });
    openSessions.delete(k);
  }
}

/**
 * 서버 startup 시 호출. endedAt=null row를 24h cap으로 close.
 */
export async function cleanupOrphans(): Promise<void> {
  const orphans = await prisma.channelDwellSession.findMany({
    where: { endedAt: null },
    select: { id: true, startedAt: true },
  });
  const now = Date.now();
  const TWENTY_FOUR_H_MS = 24 * 60 * 60_000;

  for (const o of orphans) {
    const elapsed = now - o.startedAt.getTime();
    const durationMs = Math.min(elapsed, TWENTY_FOUR_H_MS);
    const endedAt = new Date(o.startedAt.getTime() + durationMs);
    await prisma.channelDwellSession.update({
      where: { id: o.id },
      data: { endedAt, durationMs },
    });
  }

  if (orphans.length > 0) {
    // eslint-disable-next-line no-console
    console.log(`[channel-dwell-session] cleanupOrphans closed ${orphans.length} rows`);
  }
}
```

- [ ] **Step 4: 테스트 재실행**

```bash
pnpm --filter @campfire/api test -- channel-dwell-session.test
```
Expected: PASS. 14 tests 모두 통과.

- [ ] **Step 5: typecheck**

```bash
pnpm --filter @campfire/api typecheck
```
Expected: 0 errors.

- [ ] **Step 6: 커밋**

```bash
git add apps/api/src/lib/channel-dwell-session.ts apps/api/src/lib/channel-dwell-session.test.ts
git commit -m "feat(api): channel-dwell-session lib — ref-counted channel lifecycle

- openSession / closeSession / recordChannelEnter / closeAllForUser / cleanupOrphans
- 사용자당 1 채널 invariant (마지막 join wins)
- Phase 1 activity-session 패턴 재사용"
```

---

## Task 4: server.ts startup channel-dwell cleanupOrphans 호출

**Files:**
- Modify: `apps/api/src/server.ts`

- [ ] **Step 1: import 추가**

`apps/api/src/server.ts`의 import 영역 (`cleanupOrphans as cleanupActivityOrphans` 비슷한 줄 또는 `activity-session` import 근처)에 추가. 기존 `import { cleanupOrphans } from './lib/activity-session.js';` 줄을 다음으로 교체:

```ts
import { cleanupOrphans as cleanupActivityOrphans } from './lib/activity-session.js';
import { cleanupOrphans as cleanupChannelDwellOrphans } from './lib/channel-dwell-session.js';
```

- [ ] **Step 2: 기존 호출부 갱신**

기존 `await cleanupOrphans();` 호출을 다음으로 교체:

```ts
  // 활동 세션 orphan cleanup — Phase 1 (class 단위)
  try {
    await cleanupActivityOrphans();
  } catch (err) {
    console.error('[activity-session] cleanupOrphans failed:', err);
  }

  // 채널 dwell orphan cleanup — Phase 2 (channel 단위)
  try {
    await cleanupChannelDwellOrphans();
  } catch (err) {
    console.error('[channel-dwell-session] cleanupOrphans failed:', err);
  }
```

- [ ] **Step 3: typecheck**

```bash
pnpm --filter @campfire/api typecheck
```
Expected: 0 errors.

- [ ] **Step 4: 커밋**

```bash
git add apps/api/src/server.ts
git commit -m "feat(api): cleanup channel dwell orphans on startup"
```

---

## Task 5: chat-handler.ts hook 확장 (TEXT/ANNOUNCEMENT 채널만)

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts`

- [ ] **Step 1: import 추가**

`apps/api/src/socket/chat-handler.ts`의 import 영역 (`recordChannelEnter` from activity-session 줄 근처)에 추가:

```ts
import { recordChannelEnter as recordActivityEnter } from '../lib/activity-session.js';
import { recordChannelEnter as recordChannelDwellEnter } from '../lib/channel-dwell-session.js';
```

기존 `import { recordChannelEnter } from '../lib/activity-session.js';` 줄을 위 첫 줄로 교체 (alias 도입). 호출 사이트도 함께 갱신.

- [ ] **Step 2: chat:channel:join hook 확장**

기존 `chat:channel:join` 핸들러 내 `recordChannelEnter(socket.user.id, channel.classId)` 호출부를 다음으로 교체:

```ts
    // 활동 세션 라이프사이클 — 클래스 채널 진입 (DM 제외).
    try {
      await recordActivityEnter(socket.user.id, channel.classId);
    } catch (err) {
      console.error('[activity-session] recordChannelEnter failed:', err);
    }

    // 채널 dwell 세션 — TEXT/ANNOUNCEMENT만 (VOICE/DM 제외).
    // DM은 위 early return으로 처리됨. VOICE는 type 체크로 제외.
    if (channel.type === 'TEXT' || channel.type === 'ANNOUNCEMENT') {
      try {
        await recordChannelDwellEnter(socket.user.id, channelId, channel.classId);
      } catch (err) {
        console.error('[channel-dwell-session] recordChannelEnter failed:', err);
      }
    }
```

위 코드는 `socket.join(\`channel:${channelId}\`);` 직후 위치. channel은 `prisma.channel.findUnique`로 이미 조회됨.

- [ ] **Step 3: channel 조회 select에 type 포함 확인**

기존 `prisma.channel.findUnique({ where: { id: channelId }, select: {...} })` 호출에 `type: true`가 select 되어 있는지 확인. 없으면 추가. (현재 코드는 이미 `type: true` 포함되어 있음 — DM 분기 처리에 사용 중.)

- [ ] **Step 4: typecheck**

```bash
pnpm --filter @campfire/api typecheck
```
Expected: 0 errors.

- [ ] **Step 5: 커밋**

```bash
git add apps/api/src/socket/chat-handler.ts
git commit -m "feat(api): chat:channel:join triggers channel dwell session (TEXT/ANNOUNCEMENT)"
```

---

## Task 6: presence-handler.ts 확장 (channel-dwell closeAllForUser)

**Files:**
- Modify: `apps/api/src/socket/presence-handler.ts`

- [ ] **Step 1: import 추가 (alias 도입)**

기존 `import { closeAllForUser } from '../lib/activity-session.js';` 줄을 다음으로 교체:

```ts
import { closeAllForUser as closeAllActivitySessions } from '../lib/activity-session.js';
import { closeAllForUser as closeAllChannelDwellSessions } from '../lib/channel-dwell-session.js';
```

기존 호출부 (`closeAllForUser(...)`)도 새 alias로 모두 교체.

- [ ] **Step 2: user:status:update 핸들러 확장**

기존 status IDLE/DND/INVISIBLE 전환 시 호출하는 try-catch 블록을 다음과 같이 확장:

```ts
    // IDLE/DND/INVISIBLE로 전환되면 모든 열린 활동/채널 세션 종료
    try {
      if (presence.status === 'IDLE' || presence.status === 'DND' || presence.status === 'INVISIBLE') {
        await closeAllActivitySessions(socket.user.id);
        await closeAllChannelDwellSessions(socket.user.id);
      }
    } catch (err) {
      console.error('[activity-session/channel-dwell] status transition close failed:', err);
    }
```

- [ ] **Step 3: disconnect 핸들러 확장**

기존 disconnect에서 fire-and-forget 호출하던 부분을 다음과 같이 확장:

```ts
      // 마지막 소켓 disconnect — 모든 활동/채널 dwell 세션 close
      void closeAllActivitySessions(userId).catch((err) => {
        console.error('[activity-session] disconnect close failed:', err);
      });
      void closeAllChannelDwellSessions(userId).catch((err) => {
        console.error('[channel-dwell-session] disconnect close failed:', err);
      });
```

- [ ] **Step 4: typecheck + test**

```bash
pnpm --filter @campfire/api typecheck
pnpm --filter @campfire/api test
```
Expected: 0 errors, 모든 테스트 PASS.

- [ ] **Step 5: 커밋**

```bash
git add apps/api/src/socket/presence-handler.ts
git commit -m "feat(api): close channel dwell sessions on status/disconnect"
```

---

## Task 7: GET /api/v1/classes/[classId]/activity/members/[userId]/channels endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/activity/members/[userId]/channels/route.ts`

- [ ] **Step 1: route 파일 작성**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string; userId: string }> };

export const GET = withErrorHandler(async (_req: Request, { params }: Ctx) => {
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

  // KST 오늘 00:00 UTC 환산 (Phase 1 endpoint와 동일)
  const kstNow = new Date();
  const kstOffsetMs = 9 * 60 * 60 * 1000;
  const kstNowMs = kstNow.getTime() + kstOffsetMs;
  const kstStartOfDayMs = Math.floor(kstNowMs / (24 * 60 * 60 * 1000)) * (24 * 60 * 60 * 1000);
  const startOfDayUtc = new Date(kstStartOfDayMs - kstOffsetMs);

  const sessions = await prisma.channelDwellSession.findMany({
    where: {
      userId,
      classId,
      startedAt: { gte: startOfDayUtc },
    },
    include: {
      channel: { select: { id: true, name: true, type: true } },
    },
    orderBy: { startedAt: 'asc' },
  });

  // channelId별 집계
  const byChannel = new Map<string, {
    channelName: string;
    channelType: 'TEXT' | 'ANNOUNCEMENT';
    durationMs: number;
    lastSeenAt: Date | null;
  }>();

  const nowMs = Date.now();
  for (const s of sessions) {
    // 채널이 TEXT/ANNOUNCEMENT 아닌 row가 들어올 가능성 — 안전하게 skip
    if (s.channel.type !== 'TEXT' && s.channel.type !== 'ANNOUNCEMENT') continue;

    const acc = byChannel.get(s.channelId) ?? {
      channelName: s.channel.name,
      channelType: s.channel.type,
      durationMs: 0,
      lastSeenAt: null,
    };

    if (!acc.lastSeenAt || s.startedAt > acc.lastSeenAt) {
      acc.lastSeenAt = s.startedAt;
    }

    const endMs = s.endedAt ? s.endedAt.getTime() : nowMs;
    acc.durationMs += Math.max(0, endMs - s.startedAt.getTime());

    byChannel.set(s.channelId, acc);
  }

  const channels = Array.from(byChannel.entries())
    .map(([channelId, c]) => ({
      channelId,
      channelName: c.channelName,
      channelType: c.channelType,
      durationMs: c.durationMs,
      lastSeenAt: c.lastSeenAt?.toISOString() ?? null,
    }))
    .filter((c) => c.durationMs > 0)
    .sort((a, b) => b.durationMs - a.durationMs);

  return NextResponse.json({ data: { channels } });
});
```

- [ ] **Step 2: typecheck + lint**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 0 errors. 기존 livekit warning은 무시.

- [ ] **Step 3: 커밋**

```bash
git add 'apps/web/src/app/api/v1/classes/[classId]/activity/members/[userId]/channels/route.ts'
git commit -m "feat(web): add member channel dwell endpoint"
```

---

## Task 8: ClassActivityTab.tsx 카드 click + expand + lazy fetch

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx`

- [ ] **Step 1: import 추가 + state 확장**

기존 import에 ChannelDwellDto 추가:

```ts
import type { ActivityMemberDto, ChannelDwellDto } from '@campfire/shared';
```

기존 상단 STATUS_COLOR / STATUS_LABEL / ROLE_LABEL 아래에 새 type 추가:

```ts
type ChannelBreakdownState = ChannelDwellDto[] | 'loading' | 'error';
```

기존 component 본문 안 `now` state 다음에 새 state 추가:

```ts
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [channelBreakdown, setChannelBreakdown] = useState<Map<string, ChannelBreakdownState>>(new Map());
```

- [ ] **Step 2: lazy fetch 함수 추가**

기존 `fetchData` callback 다음에 추가:

```ts
  const fetchChannelBreakdown = useCallback(async (userId: string) => {
    setChannelBreakdown((prev) => new Map(prev).set(userId, 'loading'));
    try {
      const res = await fetch(`/api/v1/classes/${classId}/activity/members/${userId}/channels`);
      if (!res.ok) {
        setChannelBreakdown((prev) => new Map(prev).set(userId, 'error'));
        return;
      }
      const json = await res.json();
      setChannelBreakdown((prev) => new Map(prev).set(userId, json.data.channels));
    } catch {
      setChannelBreakdown((prev) => new Map(prev).set(userId, 'error'));
    }
  }, [classId]);

  const handleCardClick = useCallback((userId: string) => {
    if (expandedUserId === userId) {
      setExpandedUserId(null);
      return;
    }
    setExpandedUserId(userId);
    if (!channelBreakdown.has(userId)) {
      void fetchChannelBreakdown(userId);
    }
  }, [expandedUserId, channelBreakdown, fetchChannelBreakdown]);
```

- [ ] **Step 3: 카드 렌더링 + expand 추가**

기존 `<li key={m.userId} ...>` 블록을 다음과 같이 교체:

```tsx
            <li
              key={m.userId}
              className={`flex flex-col gap-2 rounded-lg border border-[#202225] bg-[#2c2e35] p-3 cursor-pointer transition-colors hover:bg-[#34363c] ${expandedUserId === m.userId ? 'sm:col-span-2' : ''}`}
              onClick={() => handleCardClick(m.userId)}
              aria-expanded={expandedUserId === m.userId}
              role="button"
            >
              <div className="flex items-center gap-3">
                <div className="relative">
                  <Avatar name={m.name} avatarUrl={m.avatarUrl} userId={m.userId} size="md" />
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
              </div>
              {expandedUserId === m.userId && (
                <ChannelBreakdownSection
                  state={channelBreakdown.get(m.userId)}
                />
              )}
            </li>
```

- [ ] **Step 4: ChannelBreakdownSection 컴포넌트 추가 (같은 파일 안)**

main component export 함수 다음 (또는 위)에:

```tsx
function ChannelBreakdownSection({ state }: { state: ChannelBreakdownState | undefined }): JSX.Element {
  if (state === undefined || state === 'loading') {
    return (
      <div className="mt-1 flex items-center gap-2 border-t border-[#202225] pt-2 text-xs text-zinc-500">
        <Loader2 className="animate-spin" size={12} /> 채널 통계 불러오는 중...
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div className="mt-1 border-t border-[#202225] pt-2 text-xs text-red-400">
        채널 통계 로드 실패
      </div>
    );
  }
  if (state.length === 0) {
    return (
      <div className="mt-1 border-t border-[#202225] pt-2 text-xs text-zinc-400">
        오늘 활동한 채널이 없습니다.
      </div>
    );
  }
  return (
    <div className="mt-1 max-h-48 overflow-y-auto border-t border-[#202225] pt-2">
      <div className="mb-1 text-[11px] font-semibold text-zinc-400">오늘 채널별 시간</div>
      <ul className="space-y-1">
        {state.map((c) => (
          <li key={c.channelId} className="flex items-center justify-between text-xs">
            <span className="truncate text-zinc-300">
              <span className="text-zinc-500">#</span>{c.channelName}
            </span>
            <span className="ml-2 font-mono text-zinc-400">{formatDuration(c.durationMs)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 5: typecheck + lint**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 0 errors.

만약 `cursor-pointer`가 의도치 않게 inner element 클릭에도 적용되면 `e.stopPropagation`이 필요할 수 있음. 현재 카드 안에 click 핸들러는 카드 자체만 가짐 — 안전.

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx
git commit -m "feat(web): ClassActivityTab — 멤버 카드 click expand + 채널 dwell breakdown"
```

---

## Task 9: 전체 verify + 운영 검증

- [ ] **Step 1: 전체 verify (worktree)**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/api test
pnpm --filter @campfire/api typecheck
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```
Expected: 모두 pass, 0 errors.

- [ ] **Step 2: 로컬 dev 서버 boot 검증**

```bash
cd /private/tmp/activity-tracking-wt
pnpm --filter @campfire/api dev > /tmp/api-p2.log 2>&1 &
pnpm --filter @campfire/web dev > /tmp/web-p2.log 2>&1 &
sleep 15
grep -E 'listening|Ready' /tmp/api-p2.log /tmp/web-p2.log
```
Expected: api `[api] listening on :3001`, web `Ready in Xs`.

- [ ] **Step 3: endpoint 401 검증**

```bash
curl -s -w "\n[HTTP %{http_code}]" \
  http://localhost:3000/api/v1/classes/cls-backend-5/activity/members/some-user-id/channels
```
Expected: `{"error":{...}}` 401.

- [ ] **Step 4: 서버 종료**

```bash
pkill -f 'pnpm --filter @campfire/api dev'
pkill -f 'pnpm --filter @campfire/web dev'
```

- [ ] **Step 5: rebase + push + PR**

```bash
cd /private/tmp/activity-tracking-wt
git fetch origin main
git rebase origin/main
git push -u origin feature/channel-dwell-phase2

gh pr create --title "feat: activity tracking Phase 2 — ChannelDwellSession + 멤버 카드 채널 breakdown" --body "$(cat <<'EOF'
## Summary
- ChannelDwellSession 테이블 (userId×channelId 단위, TEXT/ANNOUNCEMENT만)
- chat:channel:join hook + presence-handler 통합 (Phase 1과 병렬)
- 멤버 카드 click → expand → 채널별 dwell 시간 lazy fetch

## Spec
docs/superpowers/specs/2026-05-12-channel-dwell-tracking-phase2-design.md

## Test plan
- [x] pnpm verify
- [x] 로컬 endpoint 401 검증
- [ ] 운영 배포 후 채널 전환 3회 → DB row 검증 + UI 확인

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 6: 머지 + 배포 + 운영 검증**

PR 머지 후:

```bash
cd /private/tmp/activity-tracking-wt
git fetch origin main
bash infra/deploy.sh 152.70.246.166
```

배포 완료 후:
- 운영에서 본인 채널 3회 전환 → DB 검증:

```bash
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -c \
  "SELECT cds.id, u.name, ch.name AS channel, cds.started_at, cds.ended_at, cds.duration_ms FROM channel_dwell_sessions cds JOIN users u ON u.id=cds.user_id JOIN channels ch ON ch.id=cds.channel_id ORDER BY cds.started_at DESC LIMIT 10;"'
```

- 본인 카드 클릭 → 채널 breakdown 노출 확인.

---

## Self-Review 결과

### 1. Spec coverage

| Spec 섹션 | Task |
|---|---|
| §3 아키텍처 (channel-dwell-session.ts, chat-handler hook, presence-handler 확장) | T3, T5, T6 |
| §4 데이터 모델 (ChannelDwellSession + 4 indexes) | T1 |
| §5 라이프사이클 (START/END 트리거, 멀티탭, 마지막 join wins) | T3 |
| §6 API endpoint | T7 |
| §7 UI (카드 click + expand + lazy fetch) | T8 |
| §8 Edge cases (VOICE/DM 제외, 클래스 이동, orphan) | T3, T5 |
| §9 테스트 | T3, T9 |
| §10 다음 phase 연결점 | 별도 task |

### 2. Placeholder scan
- 없음. 모든 step에 실제 코드/명령/expected output.

### 3. Type consistency
- `ChannelDwellDto` (T2) → API 응답 (T7) → 컴포넌트 props (T8) 모두 동일
- `recordChannelEnter / openSession / closeSession / closeAllForUser / cleanupOrphans` lib 시그니처가 T5/T6의 호출 사이트와 일치
- alias `recordActivityEnter` / `recordChannelDwellEnter` / `closeAllActivitySessions` / `closeAllChannelDwellSessions` 도입 — Task 5/6에서 동일하게 사용

### 4. 발견 사항
- T1 step 3 (Channel 모델 reverse relation) — Phase 1에서는 누락된 항목. 추가 필요. 빠짐없이 포함됨.
- T5에서 alias 도입은 호출 사이트 변경 동반 — task description에 명시함
- T8 ChannelBreakdownSection은 같은 파일에 정의 — 별 파일로 분리 가능하지만 YAGNI

플랜 완성. 9개 task. TDD 흐름 유지 (T3에서 테스트 먼저).
