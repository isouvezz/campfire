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
 * 채널 dwell 세션 종료. refCount > 1 → 감소, refCount=1 → UPDATE + state 제거.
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
 * 채널 진입 이벤트:
 * - 같은 채널 이미 열려있음: no-op
 * - 다른 채널 열려있음 (같은 user): 이전 close + 새 open ("마지막 join wins")
 * - 열린 세션 없음: open
 */
export async function recordChannelEnter(userId: string, channelId: string, classId: string): Promise<void> {
  if (openSessions.has(key(userId, channelId))) return;

  // 다른 채널 열려있으면 close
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
