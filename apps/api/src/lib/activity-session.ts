import { prisma } from './prisma.js';

// NOTE: in-memory state assumes single api instance (Phase 1 spec §3).
// Multi-instance deployment requires Redis-backed state — out of scope for Phase 1.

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
  const startMs = await getSessionStartMs(state.sessionId, now);
  await prisma.activitySession.update({
    where: { id: state.sessionId },
    data: {
      endedAt: now,
      durationMs: now.getTime() - startMs,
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
 * - 동일 클래스 이미 열려있음: no-op
 * - 다른 클래스 열려있음: 이전 close + 새 open
 * - 열린 세션 없음: open
 */
export async function recordChannelEnter(userId: string, classId: string): Promise<void> {
  // 같은 클래스에 이미 열린 세션 있으면 no-op
  if (openSessions.has(key(userId, classId))) return;

  // 다른 클래스에 열린 세션 있으면 close (이동)
  for (const [k, state] of openSessions.entries()) {
    if (k.startsWith(`${userId}:`)) {
      const now = new Date();
      const startMs = await getSessionStartMs(state.sessionId, now);
      await prisma.activitySession.update({
        where: { id: state.sessionId },
        data: { endedAt: now, durationMs: now.getTime() - startMs },
      });
      openSessions.delete(k);
      // 1 클래스만 active 정상 — 1개 close 후 break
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
 * 특정 사용자의 모든 열린 세션 close. IDLE/DND/INVISIBLE 전환 시 또는 마지막 소켓 disconnect 시 호출.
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

/**
 * 서버 startup 시 호출. endedAt=null인 row 모두 close.
 * - 24h 미만 경과: 실제 경과 시간으로 close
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
