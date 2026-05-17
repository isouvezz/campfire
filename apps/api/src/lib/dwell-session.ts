import { Prisma, type DwellSession, type DwellType } from '@prisma/client';
import { prisma } from './prisma.js';

// 통합 dwell 라이프사이클 모듈 (Phase 4a Task 3).
// CHAT_CHANNEL / VOICE_CHANNEL / LOUNGE / DM / VIDEO_LECTURE 전 type 공통 lifecycle.
// idempotent open + exclusive 옵션 + type별 orphan cleanup.

export interface OpenDwellSessionParams {
  userId: string;
  classId: string | null;
  type: DwellType;
  targetId: string | null;
  meta?: Record<string, unknown>;
  /**
   * 같은 type의 다른 targetId 활성 row를 모두 close 후 새 row open.
   * 단일 채널 join 등 한 번에 하나만 활성이어야 하는 호출자에서 true.
   * 배치 join처럼 같은 type 다수 동시 활성이 정상인 경우 false (기본값).
   */
  closeOtherTargetsOfSameType?: boolean;
}

export interface CloseDwellSessionParams {
  userId: string;
  type: DwellType;
  targetId: string | null;
  /** metaJson에 병합할 메타 (cleanupReason 등). */
  meta?: Record<string, unknown>;
}

/**
 * type별 orphan cleanup 최대 경과 시간 (hours).
 * 운영 근거: 채팅/DM은 idle하게 열어둠 (24h), 음성/라운지는 장시간 회의 여유 (6h),
 * 강의는 8h. webhook 지연(보통 분 단위)을 흡수하되 좀비 row가 며칠 누적 X.
 */
const MAX_AGE_BY_TYPE: Record<DwellType, number> = {
  CHAT_CHANNEL: 24,
  VOICE_CHANNEL: 6,
  LOUNGE: 6,
  VIDEO_LECTURE: 8,
  DM: 24,
};

function mergeMeta(
  existing: Prisma.JsonValue | null | undefined,
  incoming: Record<string, unknown> | undefined,
): Prisma.InputJsonValue | undefined {
  if (!incoming || Object.keys(incoming).length === 0) {
    return existing == null ? undefined : (existing as Prisma.InputJsonValue);
  }
  const base =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? (existing as Record<string, unknown>)
      : {};
  return { ...base, ...incoming } as Prisma.InputJsonValue;
}

/**
 * dwell 세션 open.
 * - 같은 (userId, type, targetId) 활성 row 존재 시 그대로 반환 (idempotent).
 * - closeOtherTargetsOfSameType=true면 같은 type의 다른 targetId 활성 row 먼저 close.
 * - 트랜잭션 안에서 findFirst → create로 race 윈도우 최소화 (ReadCommitted).
 *
 * 같은 사용자/같은 (type,targetId) 동시 open은 정상 시나리오가 아니나, 만약 발생하면
 * 중복 row가 생길 수 있음. cleanupOrphans / closeAllForUser가 결국 close하므로 데이터 손상 X.
 */
export async function openDwellSession(p: OpenDwellSessionParams): Promise<DwellSession> {
  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.dwellSession.findFirst({
        where: {
          userId: p.userId,
          type: p.type,
          targetId: p.targetId,
          endedAt: null,
        },
      });
      if (existing) return existing;

      if (p.closeOtherTargetsOfSameType) {
        await tx.dwellSession.updateMany({
          where: {
            userId: p.userId,
            type: p.type,
            endedAt: null,
            NOT: { targetId: p.targetId },
          },
          data: { endedAt: new Date() },
        });
      }

      return tx.dwellSession.create({
        data: {
          userId: p.userId,
          classId: p.classId,
          type: p.type,
          targetId: p.targetId,
          metaJson:
            p.meta && Object.keys(p.meta).length > 0
              ? (p.meta as Prisma.InputJsonValue)
              : Prisma.JsonNull,
        },
      });
    },
    { isolationLevel: 'ReadCommitted' },
  );
}

/**
 * dwell 세션 close.
 * - endedAt=null인 매칭 row를 endedAt=now로 update + metaJson 병합.
 * - 매칭 row가 이미 endedAt 채워져 있으면 (webhook 지연으로 cleanup이 먼저 cap한 경우 등)
 *   no-op으로 row를 그대로 반환. 멱등 보장.
 * - 매칭 row가 아예 없으면 null 반환.
 */
export async function closeDwellSession(
  p: CloseDwellSessionParams,
): Promise<DwellSession | null> {
  // 같은 (userId, type, targetId)의 가장 최근 row 1개 조회.
  // endedAt=null 우선, 없으면 가장 최근 endedAt 채워진 row를 확인하여 no-op 판정.
  const row = await prisma.dwellSession.findFirst({
    where: { userId: p.userId, type: p.type, targetId: p.targetId },
    orderBy: { startedAt: 'desc' },
  });
  if (!row) return null;
  if (row.endedAt !== null) {
    // 이미 close됨 — webhook 지연 케이스. 데이터 변경 없이 반환 (멱등).
    return row;
  }

  const merged = mergeMeta(row.metaJson, p.meta);
  return prisma.dwellSession.update({
    where: { id: row.id },
    data: {
      endedAt: new Date(),
      metaJson: merged === undefined ? Prisma.JsonNull : merged,
    },
  });
}

/**
 * 사용자의 모든 endedAt=null row를 close.
 * reason이 주어지면 metaJson에 { cleanupReason: reason } 병합.
 * 반환: close된 row 개수.
 */
export async function closeAllForUser(userId: string, reason?: string): Promise<number> {
  const rows = await prisma.dwellSession.findMany({
    where: { userId, endedAt: null },
    select: { id: true, metaJson: true },
  });
  if (rows.length === 0) return 0;

  const now = new Date();
  let count = 0;
  for (const row of rows) {
    const merged = reason
      ? mergeMeta(row.metaJson, { cleanupReason: reason })
      : row.metaJson != null
        ? (row.metaJson as Prisma.InputJsonValue)
        : undefined;
    await prisma.dwellSession.update({
      where: { id: row.id },
      data: {
        endedAt: now,
        metaJson: merged === undefined ? Prisma.JsonNull : merged,
      },
    });
    count += 1;
  }
  return count;
}

/**
 * type별 MAX_AGE_BY_TYPE 적용하여 stale 활성 row를 cap.
 * - 각 type에 대해 startedAt < now - maxAge 이고 endedAt=null인 row를 찾아
 *   endedAt = startedAt + maxAge로 set.
 * - metaJson에 { cleanupReason: 'orphan_timeout' } 병합.
 * 반환: 총 cap된 row 개수.
 */
export async function cleanupOrphans(): Promise<number> {
  let total = 0;
  for (const [typeKey, hours] of Object.entries(MAX_AGE_BY_TYPE)) {
    const type = typeKey as DwellType;
    const cutoff = new Date(Date.now() - hours * 3600_000);
    const stale = await prisma.dwellSession.findMany({
      where: { type, endedAt: null, startedAt: { lt: cutoff } },
      select: { id: true, startedAt: true, metaJson: true },
    });
    for (const row of stale) {
      const endedAt = new Date(row.startedAt.getTime() + hours * 3600_000);
      const merged = mergeMeta(row.metaJson, { cleanupReason: 'orphan_timeout' });
      await prisma.dwellSession.update({
        where: { id: row.id },
        data: {
          endedAt,
          metaJson: merged === undefined ? Prisma.JsonNull : merged,
        },
      });
      total += 1;
    }
  }
  if (total > 0) {
    // eslint-disable-next-line no-console
    console.log(`[dwell-session] cleanupOrphans capped ${total} row(s)`);
  }
  return total;
}
