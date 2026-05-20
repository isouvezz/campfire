/**
 * 어드민 메트릭 단일 정의 — 모든 admin API route가 import해 사용.
 *
 * 배경: 같은 의미 데이터 ("활성 사용자", "전체 메시지" 등)가 페이지/route마다
 * 다르게 정의되어 있어 사용자가 어느 숫자가 진짜인지 모름. 단일 helper로 통일.
 *
 * spec: docs/superpowers/specs/2026-05-20-admin-metrics-defs.md (ADR-pending)
 */

/** heartbeat이 활성으로 인정되는 시간 window. monitoring/route.ts와 동일. */
export const HEARTBEAT_FRESHNESS_MS = 90_000;

/** KST offset (UTC + 9h). */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * KST 자정을 UTC Date로 반환.
 * 컨테이너는 보통 UTC라 `setHours(0,0,0,0)`는 UTC 자정이 되어
 * 한국에서는 매일 09:00에 "오늘"이 리셋되는 버그가 생긴다. 이 helper로 KST 자정 기준.
 */
export function kstStartOfToday(now: Date = new Date()): Date {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  kst.setUTCHours(0, 0, 0, 0);
  return new Date(kst.getTime() - KST_OFFSET_MS);
}

/**
 * "활성 사용자" Prisma where 조건.
 *  - status != OFFLINE
 *  - lastHeartbeatAt > now - 90s
 */
export function activeUsersWhere() {
  return {
    status: { not: 'OFFLINE' as const },
    lastHeartbeatAt: { gt: new Date(Date.now() - HEARTBEAT_FRESHNESS_MS) },
  };
}

/**
 * "전체 유저 (봇 제외)" Prisma where 조건.
 *  - globalRole != BOT
 *  - isActive: true (비활성/soft-delete 사용자 제외)
 *
 * 단순 "BOT 제외"만 원하면 `{ globalRole: { not: 'BOT' } }` 직접 사용.
 */
export function realUsersWhere() {
  return {
    globalRole: { not: 'BOT' as const },
    isActive: true,
  };
}

/**
 * "메시지 카운트" Prisma where 조건 fragment.
 *  - deletedAt: null (soft-delete 제외)
 *
 * 사용: `prisma.message.count({ where: { ...messageCountWhere(), channelId: ... } })`
 */
export function messageCountWhere<T extends Record<string, unknown>>(extra?: T) {
  return {
    deletedAt: null,
    ...(extra ?? ({} as T)),
  };
}

/**
 * "활성 클래스 (archived 제외)" Prisma where 조건.
 */
export function activeClassesWhere() {
  return { isArchived: false };
}
