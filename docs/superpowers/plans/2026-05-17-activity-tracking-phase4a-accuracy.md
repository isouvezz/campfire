# Activity Tracking Phase 4a — Accuracy Implementation Plan (v2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Presence/Activity 데이터 신뢰성을 회복한다. 미접속자 ONLINE 잔존을 90s 안에 해소하고, 라운지/음성/DM/초기 로딩 등 누락 활동을 통합 DwellSession으로 일관 추적한다.

**Architecture:** User.lastHeartbeatAt + 클라이언트 60s heartbeat ping + 서버 60s sweep cron(이전 sweep 완료 후 시작, lock). 통합 `dwell_sessions` 테이블 + DwellType enum (CHAT_CHANNEL/VOICE_CHANNEL/LOUNGE/DM/VIDEO_LECTURE) + DwellSession.classId nullable (DM 허용). 모든 entry/exit 지점에 hook 일관 적용 — chat-handler (TEXT/ANNOUNCEMENT/DM 책임), voice-handler (VOICE 책임), LiveKit webhook (LOUNGE/VIDEO_LECTURE 책임). 라운지 좌표는 LoungePosition + kind enum(SPAWN/SAMPLE)으로 입장 1회 + 30s 샘플 구분 저장. orphan cleanup 5분 주기. socket dwell:update event 발생 (UI wire는 4b).

**Tech Stack:** Next.js 15 App Router, Prisma 6, TypeScript strict, Socket.io 4.x (apps/api), vitest, LiveKit webhook.

**Spec:** `docs/superpowers/specs/2026-05-17-activity-tracking-phase4-monitoring-design.md`

**확정된 정책 (사용자 결정 2026-05-17):**
- DM 정책: `classId=null` 허용. DM 활동을 DwellSession에 기록하며 모니터링.
- Heartbeat 간격: 60s. (timeout 90s = heartbeat 1회 loss + 30s margin. 모바일 배터리 영향 무시할 수준의 작은 emit.)
- LoungePosition: `kind` enum (SPAWN/SAMPLE) 분리. 입장 좌표 보존 + 30s 샘플 upsert 별개.
- Webhook room 명명: 현 유지 (`class-{classId}` / `class-{classId}-lounge`). classId가 대시 포함이므로 parseRoomName은 `endsWith('-lounge')` 우선 분기.

**Scope (Phase 4a):**
- Presence 정확성 (heartbeat + timeout + disconnect 즉시 DB OFFLINE)
- 통합 `dwell_sessions` 모델 도입 + lifecycle hook 매트릭스 완성
- LoungePosition (SPAWN + SAMPLE)
- orphan cleanup 주기화 (lock + 5min)
- socket dwell:update event 발생 (UI wire는 4b)

**Out of scope (Phase 4b/4c):** 시각화 차트, 현재 위치 카드 신규 UI, `/admin/monitoring`, 신규 기능 체크리스트 문서화.

---

## File Structure

### 신규 파일

```
prisma/migrations/<timestamp>_add_dwell_sessions_and_heartbeat/migration.sql

apps/api/src/lib/
├─ dwell-session.ts                                         # 통합 dwell lifecycle
├─ dwell-session.test.ts
├─ presence-heartbeat.ts                                    # 90s timeout sweep
└─ presence-heartbeat.test.ts

apps/api/src/lib/cron/
└─ guarded-interval.ts                                      # setInterval 동시 실행 lock 헬퍼

apps/web/src/app/api/v1/classes/[classId]/lounge-position/
└─ route.ts                                                 # POST upsert (kind=SAMPLE)

apps/web/src/features/lounge/hooks/
└─ useLoungePositionSync.ts                                 # 30s REST upsert
```

### 수정 파일

```
prisma/schema.prisma                                        # User.lastHeartbeatAt + DwellSession + LoungePosition(kind)

apps/api/src/server.ts                                      # startup dwell orphan cleanup + guarded heartbeat sweep cron + 5min dwell cleanup cron
apps/api/src/socket/presence-handler.ts                     # heartbeat handler + disconnect 시 마지막 socket 판정 후 DB User.status OFFLINE 즉시 set
apps/api/src/socket/chat-handler.ts                         # TEXT/ANNOUNCEMENT/DM dwell hook (VOICE는 제외) + chat:channels:join-batch 분기
apps/api/src/socket/voice-handler.ts                        # VOICE 채널 dwell hook
apps/web/src/app/api/livekit/webhook/route.ts               # participant_joined/left → LOUNGE/VIDEO_LECTURE dwell + LoungePosition(SPAWN)
apps/web/src/features/chat/hooks/useSocket.ts               # presence:heartbeat 60s emit + dwell:update event forwarding
apps/web/src/features/lounge/controllers/PositionSyncController.tsx  # useLoungePositionSync 호출
apps/web/src/app/api/v1/classes/[classId]/activity/route.ts # derivedStatus + currentLocation (batch label fetch, DM 포함)
apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts # DwellSession 기반 type별 시간 (DM은 classId IS NULL + userId 기준)

packages/shared/src/contracts/index.ts                      # DwellType, DwellSessionDto, ActivityMemberDto 확장, ActivityReportMemberDto 확장, CurrentLocationDto
```

---

## Task 순서

| # | Task | 의존성 |
|---|---|---|
| 1 | Prisma schema + migration | — |
| 2 | Shared contracts | 1 |
| 3 | `dwell-session.ts` (idempotent + exclusive 옵션 + cleanup) + 테스트 | 1, 2 |
| 4 | `presence-heartbeat.ts` (recordHeartbeat + sweepStalePresence) + 테스트 | 1, 3 |
| 5 | `guarded-interval.ts` 헬퍼 | — |
| 6 | server.ts startup — orphan cleanup + heartbeat sweep cron + dwell cleanup cron (lock) | 3, 4, 5 |
| 7 | presence-handler.ts — heartbeat handler + 마지막 socket 안전 판정 + DB OFFLINE 즉시 | 3, 4 |
| 8 | chat-handler.ts — TEXT/ANNOUNCEMENT/DM dwell + batch loop 분기 (VOICE 제외) | 3 |
| 9 | voice-handler.ts — VOICE 채널 dwell hook | 3 |
| 10 | LiveKit webhook — LOUNGE/VIDEO_LECTURE dwell + LoungePosition SPAWN | 3 |
| 11 | `POST /api/v1/classes/[id]/lounge-position` (kind=SAMPLE upsert) | 1 |
| 12 | `useLoungePositionSync` + PositionSyncController wire | 11 |
| 13 | useSocket — 60s heartbeat emit + dwell:update window dispatch | 7 |
| 14 | activity/route.ts — derivedStatus + currentLocation (batch label fetch + DM) | 4, 8, 10 |
| 15 | activity/report/route.ts — DwellSession 기반 type별 시간 (DM 포함) | 8, 10 |
| 16 | socket dwell:update broadcast (chat-handler / voice-handler / webhook 호출자) | 8, 9, 10 |
| 17 | 전체 verify + 운영 검증 (race · webhook 지연 · cron 동시성 포함) | 1~16 |

---

## Task 1: Prisma schema + migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_dwell_sessions_and_heartbeat/migration.sql`

- [ ] **Step 1: schema.prisma**

User 모델:
```prisma
  lastHeartbeatAt   DateTime?  @map("last_heartbeat_at")
  dwellSessions     DwellSession[]
  loungePositions   LoungePosition[]
```

Class 모델:
```prisma
  dwellSessions     DwellSession[]
  loungePositions   LoungePosition[]
```

새 enum + 모델:
```prisma
enum DwellType {
  CHAT_CHANNEL
  VOICE_CHANNEL
  LOUNGE
  DM
  VIDEO_LECTURE
}

enum LoungePositionKind {
  SPAWN
  SAMPLE
}

model DwellSession {
  id        String    @id @default(cuid())
  userId    String    @map("user_id")
  classId   String?   @map("class_id")  // DM은 null 허용
  type      DwellType
  targetId  String?   @map("target_id")  // channelId/loungeRoomName/dmChannelId/videoRoomName
  startedAt DateTime  @default(now()) @map("started_at")
  endedAt   DateTime? @map("ended_at")
  metaJson  Json?     @map("meta_json")   // { spawnX, spawnY, cleanupReason 등 }

  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  class     Class?    @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@index([userId, startedAt])
  @@index([classId, type, startedAt])
  @@index([userId, type, endedAt])
  @@index([userId, type, targetId, endedAt])  // 같은 type/target 활성 row 빠른 lookup
  @@map("dwell_sessions")
}

model LoungePosition {
  id         String              @id @default(cuid())
  userId     String              @map("user_id")
  classId    String              @map("class_id")
  kind       LoungePositionKind  @default(SAMPLE)
  x          Int
  y          Int
  capturedAt DateTime            @default(now()) @map("captured_at")

  user       User                @relation(fields: [userId], references: [id], onDelete: Cascade)
  class      Class               @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@unique([userId, classId, kind])  // SPAWN 1, SAMPLE 1 per user/class
  @@index([classId, capturedAt])
  @@map("lounge_positions")
}
```

- [ ] **Step 2: migration 생성**

```bash
pnpm prisma migrate dev --name add_dwell_sessions_and_heartbeat --skip-seed
```

- [ ] **Step 3: typecheck**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/api typecheck
```

---

## Task 2: Shared contracts

**Files:**
- Modify: `packages/shared/src/contracts/index.ts`

- [ ] **Step 1: enum/DTO 추가**

```ts
export type DwellType = 'CHAT_CHANNEL' | 'VOICE_CHANNEL' | 'LOUNGE' | 'DM' | 'VIDEO_LECTURE';
export type DerivedStatus = 'ONLINE' | 'IDLE' | 'DND' | 'INVISIBLE' | 'OFFLINE';

export interface DwellSessionDto {
  id: string;
  userId: string;
  classId: string | null;
  type: DwellType;
  targetId: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface CurrentLocationDto {
  type: DwellType | null;        // null = 활동 없음
  targetId: string | null;
  targetLabel: string | null;    // "#일반" / "라운지" / "강의실" / "@사용자"
  startedAt: string | null;
}

// ActivityMemberDto (현재 상태) — derivedStatus + currentLocation 추가
export interface ActivityMemberDto {
  userId: string;
  name: string;
  role: ClassRole;
  derivedStatus: DerivedStatus;
  currentLocation: CurrentLocationDto;
  todayDurationSec: number;
  todayEnterCount: number;
  lastActiveAt: string | null;
}

// ActivityReportMemberDto (기간 집계) — type별 시간 분리
export interface ActivityReportMemberDto {
  userId: string;
  name: string;
  totalDurationSec: number;
  chatChannelDurationSec: number;
  voiceDurationSec: number;
  loungeDurationSec: number;
  videoDurationSec: number;
  dmDurationSec: number;
  attendanceDays: number;
  messageCount: number;
  topChannels: { channelId: string; channelName: string; durationSec: number }[];
}

export interface DwellUpdateEventDto {
  userId: string;
  classId: string | null;
  type: DwellType;
  targetId: string | null;
  action: 'open' | 'close';
  startedAt: string;
  endedAt: string | null;
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/shared build
pnpm --filter @campfire/web typecheck
```

---

## Task 3: dwell-session.ts (apps/api)

**Files:**
- Create: `apps/api/src/lib/dwell-session.ts`
- Create: `apps/api/src/lib/dwell-session.test.ts`

- [ ] **Step 1: 함수 시그니처**

```ts
export interface OpenDwellSessionParams {
  userId: string;
  classId: string | null;
  type: DwellType;
  targetId: string | null;
  meta?: Record<string, unknown>;
  // 같은 type의 다른 targetId 활성 row 모두 close (exclusive). 기본 false.
  closeOtherTargetsOfSameType?: boolean;
}

export async function openDwellSession(p: OpenDwellSessionParams): Promise<DwellSession>;

export async function closeDwellSession(p: {
  userId: string;
  type: DwellType;
  targetId: string | null;
  meta?: Record<string, unknown>;  // metaJson 병합
}): Promise<DwellSession | null>;

export async function closeAllForUser(userId: string, reason?: string): Promise<number>;

export async function cleanupOrphans(): Promise<number>;  // type별 MAX_AGE_BY_TYPE 적용 (내부 상수)
```

규칙 (critical 검토 #3 반영):

**Idempotent 구현 방식 — Prisma transaction 안의 findFirst + create**:
```ts
export async function openDwellSession(p: OpenDwellSessionParams) {
  return prisma.$transaction(async (tx) => {
    // 1) 같은 type/targetId 활성 row 있으면 그대로 반환 (idempotent)
    const existing = await tx.dwellSession.findFirst({
      where: { userId: p.userId, type: p.type, targetId: p.targetId, endedAt: null },
    });
    if (existing) return existing;

    // 2) exclusive 옵션: 같은 type의 다른 targetId 활성 row close
    if (p.closeOtherTargetsOfSameType) {
      await tx.dwellSession.updateMany({
        where: { userId: p.userId, type: p.type, endedAt: null, NOT: { targetId: p.targetId } },
        data: { endedAt: new Date() },
      });
    }

    // 3) 새 row create
    return tx.dwellSession.create({
      data: { userId: p.userId, classId: p.classId, type: p.type, targetId: p.targetId, metaJson: p.meta ?? undefined },
    });
  }, { isolationLevel: 'ReadCommitted' });
}
```

`@@index([userId, type, targetId, endedAt])`로 findFirst 빠른 lookup. 동시 두 호출이 같은 row 못 찾고 둘 다 create 시도하는 race가 이론상 있으나, 사용자 1명의 같은 (type, targetId) 동시 open은 정상 시나리오 아님 (사용자별 socket 순차 처리). 발생 시 같은 사용자에 중복 row 생기지만 closeAllForUser/cleanup이 결국 close하므로 데이터 손상은 없음.

- **Exclusive 옵션**: `closeOtherTargetsOfSameType=true`면 같은 type의 다른 targetId 활성 row를 모두 close 후 새 row open. chat-handler 단일 join에서 사용.
- **Batch open 안전**: 배치 join에선 `closeOtherTargetsOfSameType=false`로 N개 동시 open 허용. 호출자가 `prisma.$transaction([...])`로 묶음 (Task 8).
- **Webhook 지연 대비** (critical #5): `closeDwellSession`이 이미 endedAt 채워진 row를 만나면 변경 없이 row 반환 (no-op). cleanup orphan이 webhook 도착 전에 cap한 row를 webhook이 또 close 시도해도 멱등.

**cleanupOrphans — type별 maxAge** (re-review #3 반영):
```ts
const MAX_AGE_BY_TYPE: Record<DwellType, number> = {
  CHAT_CHANNEL: 24,    // 채팅 채널은 idle하게 오래 열어둠 — 24h cap
  VOICE_CHANNEL: 6,    // 음성 6h (장시간 회의 여유)
  LOUNGE: 6,           // 라운지 6h
  VIDEO_LECTURE: 8,    // 강의 8h
  DM: 24,              // DM 24h
};

export async function cleanupOrphans(): Promise<number> {
  let total = 0;
  for (const [type, hours] of Object.entries(MAX_AGE_BY_TYPE)) {
    const cutoff = new Date(Date.now() - hours * 3600_000);
    const stale = await prisma.dwellSession.findMany({
      where: { type: type as DwellType, endedAt: null, startedAt: { lt: cutoff } },
      select: { id: true, startedAt: true, metaJson: true },
    });
    for (const row of stale) {
      const endedAt = new Date(row.startedAt.getTime() + hours * 3600_000);
      const meta = { ...(row.metaJson as object ?? {}), cleanupReason: 'orphan_timeout' };
      await prisma.dwellSession.update({ where: { id: row.id }, data: { endedAt, metaJson: meta as any } });
      total += 1;
    }
  }
  return total;
}
```

근거: 운영에서 라운지 30분 활동도 정상이므로 24h 일괄은 과다. webhook 지연은 보통 수초 이내, 최대 분 단위. 라운지/음성 6h면 충분히 webhook race를 보정하면서 좀비 row가 며칠 누적되지 않음.

- [ ] **Step 2: 테스트 (vitest, DB 사용)**

```ts
describe('dwell-session', () => {
  it('opens new session', async () => { ... });
  it('reopen returns existing active row (idempotent)', async () => { ... });
  it('closeOtherTargetsOfSameType closes other targets and opens new', async () => { ... });
  it('batch open of N rows for same type allowed when closeOtherTargets=false', async () => { ... });
  it('close sets endedAt and merges metaJson', async () => { ... });
  it('close no-op when row already ended (webhook 지연 케이스)', async () => { ... });
  it('closeAllForUser closes multiple types/targets', async () => { ... });
  it('cleanupOrphans caps stale endedAt=null row with reason marker', async () => { ... });
});
```

- [ ] **Step 3: 구현 + 테스트 통과**

```bash
pnpm --filter @campfire/api test dwell-session.test.ts
```

**Expected:** 8/8 pass.

---

## Task 4: presence-heartbeat.ts

**Files:**
- Create: `apps/api/src/lib/presence-heartbeat.ts`
- Create: `apps/api/src/lib/presence-heartbeat.test.ts`

- [ ] **Step 1: 함수 + 상수**

```ts
export const HEARTBEAT_TIMEOUT_MS = 90_000;

export async function recordHeartbeat(userId: string): Promise<void>;

// stale users → OFFLINE + closeAllForUser
export async function sweepStalePresence(): Promise<{ transitioned: number; closedDwells: number }>;
```

sweep 로직:
```sql
UPDATE users
SET status = 'OFFLINE', status_updated_at = NOW()
WHERE status != 'OFFLINE'
  AND (last_heartbeat_at IS NULL OR last_heartbeat_at < NOW() - INTERVAL '90 seconds')
RETURNING id;
```
반환된 userId 각각에 `closeAllForUser(userId, 'heartbeat_timeout')` 호출.

- [ ] **Step 2: 테스트**

```ts
describe('presence-heartbeat', () => {
  it('recordHeartbeat updates lastHeartbeatAt', async () => { ... });
  it('sweepStalePresence transitions stale ONLINE users to OFFLINE', async () => { ... });
  it('sweepStalePresence skips already OFFLINE users', async () => { ... });
  it('sweepStalePresence skips users with recent heartbeat', async () => { ... });
  it('sweepStalePresence closes all dwell sessions on timeout', async () => { ... });
});
```

- [ ] **Step 3: 구현 + 테스트 통과**

---

## Task 5: guarded-interval.ts 헬퍼 (cron 동시성 lock)

**Files:**
- Create: `apps/api/src/lib/cron/guarded-interval.ts`

- [ ] **Step 1: 헬퍼 구현**

```ts
// 이전 실행 완료 후에만 다음 실행 트리거. 비동기 작업의 동시 실행 차단.
export function guardedInterval(name: string, intervalMs: number, fn: () => Promise<void>): () => void {
  let running = false;
  let timer: NodeJS.Timeout | null = null;
  const tick = async () => {
    if (running) {
      console.warn(`[cron:${name}] previous run still in progress, skipping`);
      return;
    }
    running = true;
    try {
      await fn();
    } catch (e) {
      console.error(`[cron:${name}] error`, e);
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => { void tick(); }, intervalMs);
  return () => { if (timer) clearInterval(timer); };
}
```

- [ ] **Step 2: 단순 테스트 (optional)**

수동: 4s sleep 함수를 1s interval로 호출 → "skipping" 로그 확인.

---

## Task 6: server.ts startup — cron 시작

**Files:**
- Modify: `apps/api/src/server.ts`

- [ ] **Step 1: import + startup 호출**

```ts
import { cleanupOrphans as cleanupDwellOrphans } from './lib/dwell-session.js';
import { sweepStalePresence } from './lib/presence-heartbeat.js';
import { guardedInterval } from './lib/cron/guarded-interval.js';

// 기존 channelDwellSession cleanup 다음 줄에 추가
await cleanupDwellOrphans();  // type별 MAX_AGE_BY_TYPE 사용 (Task 3)

// guarded cron
const stopHeartbeatSweep = guardedInterval('heartbeat-sweep', 60_000, async () => {
  await sweepStalePresence();
});

const stopDwellCleanup = guardedInterval('dwell-cleanup', 5 * 60_000, async () => {
  await cleanupDwellOrphans();
});

// process exit hook (graceful)
process.on('SIGTERM', () => { stopHeartbeatSweep(); stopDwellCleanup(); });
process.on('SIGINT', () => { stopHeartbeatSweep(); stopDwellCleanup(); });
```

- [ ] **Step 2: dev 기동 + 로그 확인**

```bash
pnpm --filter @campfire/api dev
# startup 로그에 "Server listening" + 60s 후 sweep 동작 확인
```

---

## Task 7: presence-handler.ts — heartbeat + 마지막 socket 안전 판정 + DB OFFLINE 즉시

**Files:**
- Modify: `apps/api/src/socket/presence-handler.ts`

- [ ] **Step 1: heartbeat handler**

```ts
socket.on('presence:heartbeat', async () => {
  if (!userId) return;
  await recordHeartbeat(userId);
});
```

- [ ] **Step 2: 마지막 socket 판정 race fix (critical #2)**

현재 코드는 disconnect 시 `io.sockets.sockets` 순회 시점이 race. module-scope Map 기반 ref-count로 변경.

**파일 상단 (module-scope)에 추가:**
```ts
// 사용자 ID → 활성 socket 개수. presence-handler가 connect/disconnect에서 단독 관리.
// 다중 인스턴스 환경은 Phase 5에서 Redis로 share — 현재는 single instance 가정.
const userSocketRefCount = new Map<string, number>();
```

**connect 핸들러 (auth 통과 직후, onlineUsers.set 옆에):**
```ts
const prev = userSocketRefCount.get(userId) ?? 0;
userSocketRefCount.set(userId, prev + 1);
// 첫 socket이면 user room join (DM dwell:update broadcast용 — re-review #5)
if (prev === 0) {
  socket.join(`user:${userId}`);
}
```

**disconnect 핸들러:**
```ts
socket.on('disconnect', async () => {
  // 1) 메모리 ref-count 감소
  const remaining = (userSocketRefCount.get(userId) ?? 1) - 1;
  if (remaining > 0) {
    userSocketRefCount.set(userId, remaining);
    return;  // 다른 탭 활성
  }
  userSocketRefCount.delete(userId);

  // 2) 마지막 socket → dwell 모두 close + DB OFFLINE 즉시
  await closeAllForUser(userId, 'last_socket_disconnect');
  await prisma.user.update({
    where: { id: userId },
    data: { status: 'OFFLINE', statusUpdatedAt: new Date() },
  });
  onlineUsers.delete(userId);
  io.emit('presence:update', { userId, status: 'OFFLINE' });
});
```

**기존 `io.sockets.sockets` 순회 코드 제거.** ref-count가 단일 source of truth.

연속 disconnect race(거의 동시 close 두 개)는 setImmediate로 직렬화될 수도 있으나, Socket.io의 이벤트 큐가 같은 클라이언트 이벤트는 순차 처리 보장. 다른 클라이언트끼리도 module-scope Map의 get/set은 동기 atomic이라 안전.

- [ ] **Step 3: 단위 테스트 또는 dev 수동**

수동:
1. 로그인 2개 탭 → user.status=ONLINE, refCount=2
2. 1개 탭 close → refCount=1, status 유지
3. 2번째 탭 close → refCount=0, status=OFFLINE, dwell 모두 close

---

## Task 8: chat-handler.ts — TEXT/ANNOUNCEMENT/DM dwell + batch 분기 (VOICE 제외)

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts`

- [ ] **Step 1: chat:channel:join 핸들러 type별 분기**

```ts
socket.on('chat:channel:join', async ({ channelId }) => {
  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) return;
  socket.join(`channel:${channelId}`);

  if (channel.type === 'VOICE') {
    // VOICE는 voice-handler가 담당 — 여기서 dwell hook 안 함 (high #7 중복 회피)
    return;
  }

  if (channel.type === 'DM') {
    // DM: classId=null + closeOtherTargetsOfSameType=true (한 번에 하나의 DM)
    await openDwellSession({
      userId, classId: null, type: 'DM', targetId: channelId,
      closeOtherTargetsOfSameType: true,
    });
    emitDwellUpdate(io, { userId, classId: null, type: 'DM', targetId: channelId, action: 'open', startedAt: new Date().toISOString(), endedAt: null });
    return;
  }

  // TEXT / ANNOUNCEMENT
  await openDwellSession({
    userId, classId: channel.classId, type: 'CHAT_CHANNEL', targetId: channelId,
    closeOtherTargetsOfSameType: true,
  });
  await recordActivityEnter({ userId, classId: channel.classId });
  emitDwellUpdate(io, { userId, classId: channel.classId, type: 'CHAT_CHANNEL', targetId: channelId, action: 'open', startedAt: new Date().toISOString(), endedAt: null });
});
```

`emitDwellUpdate` 헬퍼는 Task 16에서 정의.

- [ ] **Step 2: chat:channels:join-batch 보강 (critical/high #6)**

배치 join에서 채널 한꺼번에 fetch 후 type별 분기. 부분 성공 방지 위해 `prisma.$transaction`으로 묶음. 배치 내 같은 type 여러 채널 join이 정상 케이스이므로 closeOtherTargetsOfSameType=false.

```ts
socket.on('chat:channels:join-batch', async ({ channelIds }) => {
  const channels = await prisma.channel.findMany({ where: { id: { in: channelIds } } });
  for (const ch of channels) socket.join(`channel:${ch.id}`);  // socket room join은 트랜잭션 밖

  // dwell + activity는 모두 트랜잭션. 부분 성공 차단.
  const ops: PrismaPromise<unknown>[] = [];
  for (const ch of channels) {
    if (ch.type === 'VOICE') continue;  // voice-handler 일임
    if (ch.type === 'DM') {
      ops.push(prisma.dwellSession.create({
        data: { userId, classId: null, type: 'DM', targetId: ch.id },
      }));
      continue;
    }
    ops.push(prisma.dwellSession.create({
      data: { userId, classId: ch.classId, type: 'CHAT_CHANNEL', targetId: ch.id },
    }));
  }
  try {
    await prisma.$transaction(ops);
  } catch (e) {
    console.error('[chat:channels:join-batch] transaction failed', e);
    return;
  }

  // 활성 클래스가 1개로 수렴 — 첫 채널의 classId로 ActivitySession 진입 (기존 동작 유지)
  const firstClassId = channels.find(c => c.classId)?.classId;
  if (firstClassId) await recordActivityEnter({ userId, classId: firstClassId });

  // socket dwell:update broadcast (트랜잭션 성공 후)
  for (const ch of channels) {
    if (ch.type === 'VOICE') continue;
    emitDwellUpdate(io, {
      userId,
      classId: ch.type === 'DM' ? null : ch.classId,
      type: ch.type === 'DM' ? 'DM' : 'CHAT_CHANNEL',
      targetId: ch.id,
      action: 'open',
      startedAt: new Date().toISOString(),
      endedAt: null,
    });
  }
});
```

**참고**: batch는 `openDwellSession` 헬퍼 대신 직접 `prisma.dwellSession.create` 호출 — idempotent 보장이 필요 없는 초기 로딩(빈 상태)이고, 트랜잭션 한 묶음으로 처리. 만약 중복 row 가능성이 우려되면 unique constraint `(userId, type, targetId)` (active만 적용 가능한 partial index)로 보강 — Postgres 한정 syntax라 마이그레이션에 별도 SQL 필요. 현재 plan은 unique 없이 진행, race 발생 시 cleanup으로 보정.

- [ ] **Step 3: chat:channel:leave (또는 disconnect)에서 close**

명시적 leave 이벤트가 있다면 closeDwellSession 호출. 없으면 disconnect 시 closeAllForUser로 일괄 close (Task 7에서 처리).

- [ ] **Step 4: 수동 검증**

1. TEXT 채널 join → dwell_sessions row (CHAT_CHANNEL, classId)
2. DM 채널 join → row (DM, classId=null)
3. 배치 join 10개 → 10 row 동시 open
4. 다른 TEXT 채널 join (exclusive) → 이전 row close, 새 row open

---

## Task 9: voice-handler.ts — VOICE 채널 dwell hook

**Files:**
- Modify: `apps/api/src/socket/voice-handler.ts`

- [ ] **Step 1: voice:join / voice:leave에 dwell hook**

```ts
socket.on('voice:join', async ({ channelId }) => {
  // 기존: voiceParticipant create + room.join
  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel || channel.type !== 'VOICE') return;

  await openDwellSession({
    userId, classId: channel.classId, type: 'VOICE_CHANNEL', targetId: channelId,
    closeOtherTargetsOfSameType: true,  // 동시에 하나의 voice 채널만
  });
  emitDwellUpdate(io, {
    userId, classId: channel.classId, type: 'VOICE_CHANNEL', targetId: channelId,
    action: 'open', startedAt: new Date().toISOString(), endedAt: null,
  });
});

socket.on('voice:leave', async ({ channelId }) => {
  // close 전에 channel 조회로 classId 확보 (broadcast 라우팅용)
  const channel = await prisma.channel.findUnique({
    where: { id: channelId }, select: { classId: true },
  });
  // 기존: voiceParticipant delete + room.leave
  const closed = await closeDwellSession({ userId, type: 'VOICE_CHANNEL', targetId: channelId });
  emitDwellUpdate(io, {
    userId,
    classId: channel?.classId ?? null,
    type: 'VOICE_CHANNEL',
    targetId: channelId,
    action: 'close',
    startedAt: closed?.startedAt.toISOString() ?? new Date().toISOString(),
    endedAt: closed?.endedAt?.toISOString() ?? new Date().toISOString(),
  });
});
```

같은 패턴을 chat-handler의 leave 분기 + webhook의 participant_left에서도 적용 — close 전에 classId 확보 후 emitDwellUpdate 호출.

- [ ] **Step 2: 수동 검증**

음성 채널 입장 → row 생성, 다른 음성 채널 이동 → 이전 close + 새 open, leave → endedAt.

---

## Task 10: LiveKit webhook — LOUNGE/VIDEO_LECTURE + LoungePosition SPAWN

**Files:**
- Modify: `apps/web/src/app/api/livekit/webhook/route.ts`

- [ ] **Step 1: parseRoomName 헬퍼 (critical #1)**

classId가 대시 포함하므로 `endsWith('-lounge')` 우선:

```ts
export function parseRoomName(name: string): { classId: string | null; kind: 'lounge'|'video'|null } {
  if (name.endsWith('-lounge') && name.startsWith('class-')) {
    const classId = name.slice('class-'.length, -'-lounge'.length);
    return classId ? { classId, kind: 'lounge' } : { classId: null, kind: null };
  }
  if (name.startsWith('class-')) {
    const classId = name.slice('class-'.length);
    return classId ? { classId, kind: 'video' } : { classId: null, kind: null };
  }
  return { classId: null, kind: null };
}
```

단위 테스트:
- `class-cls-backend-5` → { classId: 'cls-backend-5', kind: 'video' }
- `class-cls-backend-5-lounge` → { classId: 'cls-backend-5', kind: 'lounge' }
- `class-` → { classId: null, kind: null }
- `random` → { classId: null, kind: null }

- [ ] **Step 2: participant_joined / participant_left 핸들러**

```ts
case 'participant_joined': {
  const roomName = event.room?.name ?? '';
  const userId = event.participant?.identity ?? '';
  const { classId, kind } = parseRoomName(roomName);
  if (!kind || !classId || !userId) break;

  if (kind === 'lounge') {
    const row = await openDwellSession({
      userId, classId, type: 'LOUNGE', targetId: roomName,
      closeOtherTargetsOfSameType: true,
    });
    // SPAWN 좌표 LoungePosition에 upsert (kind=SPAWN). 클라이언트가 첫 좌표 broadcast 전이라
    // 서버는 default 좌표 알 수 없음 — 클라이언트가 입장 직후 첫 lounge-position POST에서 spawn 표시.
    // 여기선 dwell open만.
    emitDwellUpdate(io, { ... });
  } else {
    await openDwellSession({
      userId, classId, type: 'VIDEO_LECTURE', targetId: roomName,
      closeOtherTargetsOfSameType: true,
    });
    emitDwellUpdate(io, { ... });
  }
  break;
}

case 'participant_left': {
  const { classId, kind } = parseRoomName(event.room?.name ?? '');
  const userId = event.participant?.identity ?? '';
  if (!kind || !userId) break;
  await closeDwellSession({
    userId,
    type: kind === 'lounge' ? 'LOUNGE' : 'VIDEO_LECTURE',
    targetId: event.room?.name ?? null,
  });
  emitDwellUpdate(io, { ... });
  break;
}
```

- [ ] **Step 3: webhook handler 단위 테스트**

parseRoomName + 핸들러 호출 시 DB row 생성·종료 확인.

---

## Task 11: POST /api/v1/classes/[id]/lounge-position (kind=SAMPLE upsert)

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/lounge-position/route.ts`

- [ ] **Step 1: 핸들러**

```ts
export const POST = withErrorHandler(async (req, { params }) => {
  const session = await auth();
  if (!session?.user) return /* 401 */;
  const { classId } = await params;
  const { x, y, kind } = await req.json() as { x: number; y: number; kind?: 'SPAWN'|'SAMPLE' };
  if (!Number.isFinite(x) || !Number.isFinite(y)) return /* 400 */;

  // enrollment 검증 또는 ADMIN
  const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
  if (!enrollment && session.user.role !== 'ADMIN') return /* 403 */;

  const k = kind === 'SPAWN' ? 'SPAWN' : 'SAMPLE';
  await prisma.loungePosition.upsert({
    where: { userId_classId_kind: { userId: session.user.id, classId, kind: k } },
    create: { userId: session.user.id, classId, kind: k, x: Math.round(x), y: Math.round(y) },
    update: { x: Math.round(x), y: Math.round(y), capturedAt: new Date() },
  });
  return NextResponse.json({ ok: true });
});
```

- [ ] **Step 2: 단위 테스트**

- enrollment 없으면 403
- 좌표 NaN → 400
- kind=SPAWN, SAMPLE 둘 다 별개로 upsert (각 1 row)
- 재호출 시 update (capturedAt 갱신)

---

## Task 12: useLoungePositionSync + PositionSyncController wire

**Files:**
- Create: `apps/web/src/features/lounge/hooks/useLoungePositionSync.ts`
- Modify: `apps/web/src/features/lounge/controllers/PositionSyncController.tsx`

- [ ] **Step 1: useLoungePositionSync 훅**

```ts
export function useLoungePositionSync(
  classId: string | null,
  getCurrentPos: () => { x: number; y: number } | null,
) {
  const spawnSentRef = useRef(false);
  useEffect(() => {
    if (!classId) return;
    spawnSentRef.current = false;

    const tick = async (kind: 'SPAWN' | 'SAMPLE') => {
      const pos = getCurrentPos();
      if (!pos) return;
      try {
        await fetch(`/api/v1/classes/${classId}/lounge-position`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...pos, kind }),
        });
      } catch {}
    };

    // 1초 후 첫 좌표 잡히면 SPAWN POST
    const spawnTimer = setTimeout(async () => {
      if (spawnSentRef.current) return;
      await tick('SPAWN');
      spawnSentRef.current = true;
    }, 1000);

    // 30s 주기 SAMPLE
    const sampleTimer = setInterval(() => { void tick('SAMPLE'); }, 30_000);

    return () => {
      clearTimeout(spawnTimer);
      clearInterval(sampleTimer);
    };
  }, [classId, getCurrentPos]);
}
```

- [ ] **Step 2: PositionSyncController에서 호출 (high #8 회피 — getCurrentPos는 stable ref)**

PositionSyncController가 자체적으로 좌표를 useRef로 추적하니, 그 ref를 노출:

```ts
const currentPosRef = useRef<{x: number; y: number} | null>(null);
const getCurrentPos = useCallback(() => currentPosRef.current, []);
useLoungePositionSync(classId, getCurrentPos);
```

- [ ] **Step 3: 수동 검증**

라운지 입장 → 1s 후 SPAWN row, 30s 후 SAMPLE row(같은 user/class). 캐릭터 이동 후 30s → SAMPLE x/y/capturedAt 갱신, SPAWN 변경 없음.

---

## Task 13: useSocket — 60s heartbeat emit + dwell:update window dispatch

**Files:**
- Modify: `apps/web/src/features/chat/hooks/useSocket.ts`

- [ ] **Step 1: heartbeat ping**

```ts
useEffect(() => {
  if (!socket || !isConnected) return;
  socket.emit('presence:heartbeat');  // 연결 직후 즉시
  const id = setInterval(() => socket.emit('presence:heartbeat'), 60_000);
  return () => clearInterval(id);
}, [socket, isConnected]);
```

**Rationale (high #9)**: 60s = timeout 90s − 30s margin. heartbeat 1회 loss 허용 + 30s 보호. 모바일 배터리는 작은 socket emit이라 무시 가능.

- [ ] **Step 2: dwell:update event 수신 → window dispatch (UI는 4b)**

```ts
useEffect(() => {
  if (!socket) return;
  function handler(payload: DwellUpdateEventDto) {
    window.dispatchEvent(new CustomEvent('campfire:dwell:update', { detail: payload }));
  }
  socket.on('dwell:update', handler);
  return () => { socket.off('dwell:update', handler); };
}, [socket]);
```

- [ ] **Step 3: 수동 검증**

devtools에 `window.addEventListener('campfire:dwell:update', console.log)` 등록 → 다른 사용자 채널 join 시 이벤트 도착.

---

## Task 14: activity/route.ts — derivedStatus + currentLocation (batch label fetch + DM)

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/activity/route.ts`

- [ ] **Step 1: derivedStatus 계산**

```ts
const STALE_MS = 90_000;
function deriveStatus(user: { status: UserStatus; lastHeartbeatAt: Date | null }): DerivedStatus {
  if (user.status === 'OFFLINE') return 'OFFLINE';
  const isStale = !user.lastHeartbeatAt || (Date.now() - user.lastHeartbeatAt.getTime()) > STALE_MS;
  return isStale ? 'OFFLINE' : user.status;
}
```

- [ ] **Step 2: 활성 dwell 일괄 조회 + label batch fetch (high #8 N+1 회피)**

```ts
// 멤버별 가장 최근 활성 dwell 1개씩 조회
const members = await prisma.enrollment.findMany({ where: { classId }, include: { user: true } });
const userIds = members.map(m => m.userId);

// 단일 query — 사용자별 최신 활성 dwell (DM 포함, classId 무관)
const activeDwells = await prisma.$queryRaw<DwellSession[]>`
  SELECT DISTINCT ON (user_id) *
  FROM dwell_sessions
  WHERE user_id = ANY(${userIds}) AND ended_at IS NULL
  ORDER BY user_id, started_at DESC;
`;
const dwellByUser = new Map(activeDwells.map(d => [d.userId, d]));

// targetId 모아서 batch fetch
const channelIds = [...new Set(activeDwells.filter(d => d.type === 'CHAT_CHANNEL' || d.type === 'VOICE_CHANNEL' || d.type === 'DM').map(d => d.targetId).filter(Boolean))];
const channels = channelIds.length > 0
  ? await prisma.channel.findMany({ where: { id: { in: channelIds as string[] } } })
  : [];
const channelById = new Map(channels.map(c => [c.id, c]));

function resolveLabel(d: DwellSession): string | null {
  if (d.type === 'CHAT_CHANNEL') return channelById.has(d.targetId!) ? `#${channelById.get(d.targetId!)!.name}` : null;
  if (d.type === 'VOICE_CHANNEL') return channelById.has(d.targetId!) ? `🔊 ${channelById.get(d.targetId!)!.name}` : null;
  if (d.type === 'DM') return '@DM';  // 상세 닉네임은 Phase 4b
  if (d.type === 'LOUNGE') return '라운지';
  if (d.type === 'VIDEO_LECTURE') return '강의실';
  return null;
}
```

- [ ] **Step 3: ActivityMemberDto 응답 구성**

```ts
const memberDtos = members.map(m => {
  const d = dwellByUser.get(m.userId);
  return {
    userId: m.userId,
    name: m.user.name,
    role: m.role,
    derivedStatus: deriveStatus(m.user),
    currentLocation: d
      ? { type: d.type, targetId: d.targetId, targetLabel: resolveLabel(d), startedAt: d.startedAt.toISOString() }
      : { type: null, targetId: null, targetLabel: null, startedAt: null },
    // todayDurationSec / todayEnterCount / lastActiveAt — 기존 로직 유지
    ...
  };
});
```

- [ ] **Step 4: 단위 테스트 또는 dev 검증**

- heartbeat 없는 ONLINE → derivedStatus=OFFLINE
- 활성 CHAT_CHANNEL → currentLocation.type=CHAT_CHANNEL, targetLabel="#일반"
- 활성 LOUNGE → targetLabel="라운지"
- 활성 dwell 없음 → currentLocation.type=null

---

## Task 15: activity/report/route.ts — DwellSession 기반 type별 시간 (DM 포함)

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/activity/report/route.ts`

- [ ] **Step 1: DwellSession 집계 query (DM 포함)**

DM은 `classId IS NULL`이지만 enrollment 기준 사용자에게 귀속:

```ts
// 사용자별, type별 시간 합산. DM은 classId 필터 제외.
const dwell = await prisma.$queryRaw<DwellAggRow[]>`
  SELECT
    user_id,
    type,
    SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at))) AS duration_sec
  FROM dwell_sessions
  WHERE user_id = ANY(${userIds})
    AND started_at >= ${start}
    AND started_at < ${end}
    AND (
      class_id = ${classId}
      OR (class_id IS NULL AND type = 'DM')  -- DM 포함
    )
  GROUP BY user_id, type;
`;
```

- [ ] **Step 2: type별 시간 응답 + topChannels**

topChannels는 CHAT_CHANNEL/VOICE_CHANNEL 한정 + targetId별 합산. 기존 패턴 유지하되 source 교체.

```ts
const reportMembers: ActivityReportMemberDto[] = members.map(m => {
  const userDwell = dwell.filter(d => d.user_id === m.userId);
  const getDuration = (t: DwellType) => userDwell.find(d => d.type === t)?.duration_sec ?? 0;
  return {
    userId: m.userId,
    name: m.user.name,
    totalDurationSec: userDwell.reduce((s, d) => s + Number(d.duration_sec), 0),
    chatChannelDurationSec: Number(getDuration('CHAT_CHANNEL')),
    voiceDurationSec: Number(getDuration('VOICE_CHANNEL')),
    loungeDurationSec: Number(getDuration('LOUNGE')),
    videoDurationSec: Number(getDuration('VIDEO_LECTURE')),
    dmDurationSec: Number(getDuration('DM')),
    attendanceDays: /* 기존 distinct day count, DwellSession 기준 */,
    messageCount: /* 기존 */,
    topChannels: /* batch fetch + 합산 */,
  };
});
```

- [ ] **Step 3: 단위 테스트**

- 라운지 dwell 있는 user → loungeDurationSec > 0
- DM dwell → dmDurationSec > 0 (classId 필터 우회 확인)
- 음성 → voiceDurationSec > 0
- 멀티 type 합산 → totalDurationSec = 각 합

---

## Task 16: socket dwell:update broadcast helper

**Files:**
- Modify: `apps/api/src/lib/dwell-session.ts` (또는 별도 emitter util)

- [ ] **Step 1: emitDwellUpdate 헬퍼**

```ts
// apps/api/src/socket/dwell-emitter.ts (별도 파일 권장)
export function emitDwellUpdate(io: Server, evt: DwellUpdateEventDto) {
  if (evt.classId) {
    io.to(`class:${evt.classId}`).emit('dwell:update', evt);
  } else {
    // DM은 본인 + 상대방 (상대 userId를 알아내는 hook 필요. 일단 본인만)
    io.to(`user:${evt.userId}`).emit('dwell:update', evt);
  }
}
```

- [ ] **Step 2: Task 8/9/10 호출자에 wire**

이미 각 Task 코드 예시에 `emitDwellUpdate(io, {...})` 포함. 일관 호출 확인.

- [ ] **Step 3: 수동 검증**

다른 사용자 채널 join → `campfire:dwell:update` window 이벤트 도착 (Task 13에서 wire).

---

## Task 17: 전체 verify + 운영 검증 (race · webhook 지연 · cron 동시성 포함)

- [ ] **Step 1: 전체 verify**

```bash
pnpm verify  # lint + typecheck + test 일괄
```

- [ ] **Step 2: 로컬 dev 시나리오**

```
A — Heartbeat timeout
1. 로그인 → DB user.status=ONLINE, last_heartbeat_at 갱신
2. 탭 강제 종료 (refCount 0)
3. 즉시 → DB status=OFFLINE (last_socket disconnect 핸들러)
4. 별도: 60s 동안 heartbeat 없으면 sweep cron이 OFFLINE 보정 (이미 OFFLINE이면 no-op)

B — 라운지 dwell + LoungePosition kind
1. 라운지 입장 → webhook participant_joined → dwell_sessions(LOUNGE) row
2. 1s 후 client SPAWN POST → lounge_positions(kind=SPAWN) row
3. 30s 후 client SAMPLE POST → lounge_positions(kind=SAMPLE) row (SPAWN과 별개)
4. 캐릭터 이동 후 30s → SAMPLE 갱신, SPAWN 보존
5. 라운지 leave → webhook participant_left → LOUNGE dwell endedAt

C — VOICE dwell
1. voice:join → dwell_sessions(VOICE_CHANNEL) row
2. 다른 voice 채널 이동 → 이전 close + 새 open
3. voice:leave → endedAt

D — DM dwell
1. DM 진입 → dwell row (type=DM, classId=null)
2. 다른 DM 이동 → 이전 close + 새 open (exclusive)

E — Batch join
1. 초기 로딩 → 채널 10개 batch join → 10 row 동시 open

F — Activity report
1. 다양한 활동 누적 후 /api/v1/classes/{id}/activity/report
2. loungeDurationSec / voiceDurationSec / dmDurationSec 모두 > 0

G — Race / Webhook 지연
1. 라운지 입장 후 webhook participant_left가 deliver 안 됨 시나리오 시뮬
   (운영에선 LiveKit 일시 단절 등) → 5min orphan cron이 endedAt cap
2. 지연된 webhook 도착 → closeDwellSession이 이미 endedAt 있는 row 만나 no-op

H — Multi-tab race
1. tab A, tab B 동시 로그인 → refCount=2
2. tab A close + tab B close 거의 동시 → 마지막 disconnect만 OFFLINE 처리
3. 동시 close 후 즉시 tab C open → status=ONLINE 복귀

I — Cron 동시성
1. heartbeat sweep cron이 일부러 sleep으로 30s 걸리게 → 60s tick에서 이전 진행 중이면 skip 로그
```

- [ ] **Step 3: 운영 배포 + 검증**

- 배포 후 admin DB 직접 조회로 신규 dwell row · LoungePosition kind 확인
- "수강생 현황 ONLINE 잔존" 재현 시도 (탭 close → 2분 후 status 확인)

---

## Test Plan

| 시나리오 | 검증 항목 | 통과 기준 |
|---|---|---|
| Heartbeat timeout | sweep cron 동작 | 90~120s 내 stale ONLINE → OFFLINE |
| Lounge dwell | webhook open/close | 입장·이탈 ≤5s 내 DB |
| LoungePosition kind | SPAWN 1, SAMPLE 1 | unique([userId,classId,kind]) 만족 |
| Voice dwell | voice-handler hook | join/leave ≤2s 내 DB |
| DM dwell | classId=null | row 생성 + report 집계 |
| Batch join | join-batch loop | N row 동시 open |
| Report 커버리지 | type별 durationSec | 0 아님 (활동 시) |
| Orphan cleanup | cron 5min + race 보정 | 24h+ row endedAt cap + metaJson reason |
| Disconnect 즉시 OFFLINE | 마지막 탭 close | ≤2s 내 DB OFFLINE |
| Multi-tab race | refCount 정확 | 동시 close 후 open 시 status 정합 |
| Cron 동시성 | guardedInterval lock | "skipping" 로그, 중복 실행 없음 |
| Webhook 지연/누락 | orphan cap + no-op close | 지연 도착해도 데이터 일관 |

---

## Self-Review 체크리스트

- [ ] Spec coverage — §3 모델, §4 lifecycle hook 매트릭스, §6 마이그레이션 전부 반영
- [ ] Placeholder scan — TODO/FIXME/'...'placeholder 없음
- [ ] Type consistency — DwellType/DwellSessionDto/ActivityMemberDto/ActivityReportMemberDto 모두 일관
- [ ] Migration safety — schema 변경이 prod DB에 호환 (nullable 추가, 신규 enum/table)
- [ ] Race condition — refCount, closeOtherTargetsOfSameType, guardedInterval, idempotent close
- [ ] Performance — dwell_sessions 인덱스 (userId, type, targetId, endedAt) 포함. activity/route.ts batch label fetch
- [ ] Logging — 모든 hook에 에러 로그
- [ ] DM 정책 — classId=null 일관 (chat-handler open, route.ts filter, report.ts OR clause)
- [ ] Webhook 지연 보정 — closeDwellSession no-op, orphan cleanup + reason marker

---

## Phase 4b Preview (참고)

- recharts 도입 + 시각화 5종 (heatmap/시계열/popularity/현재 위치 카드/timeline)
- `/admin/monitoring` 전사 페이지
- `campfire:dwell:update` window event를 UI 컴포넌트(ClassActivityTab 등)에 wire
- 클래스 설정 모달 "수강생 현황" 탭을 카드 grid + 차트 묶음으로 재편
- DM target 닉네임 lookup (emitDwellUpdate에서 상대 userId 포함하도록 확장)

4a 데이터 30일 누적 후 4b 시각화 신뢰성 확보.
