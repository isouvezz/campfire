import { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { closeAllForUser } from './dwell-session.js';

// Phase 4a Task 4 — heartbeat 기반 stale presence sweep.
// - recordHeartbeat: 클라이언트가 60s 주기로 보내는 ping을 받아 last_heartbeat_at 갱신
// - sweepStalePresence: 90s 넘도록 heartbeat 없는 ONLINE 사용자를 OFFLINE 전이 + dwell 모두 close
//
// NOTE (schema gap): 본 모듈은 plan/prompt가 가정한 UserStatus 'OFFLINE' enum 값과
// users.status_updated_at 컬럼을 raw SQL에서 참조한다. Task 1 migration은 아직 이 둘을
// 추가하지 않았다 (UserStatus = ONLINE/IDLE/DND/INVISIBLE만 존재, status_updated_at 컬럼 없음).
// 후속 task / migration에서 enum 확장 + 컬럼 추가가 선행되어야 production 실행 시
// "invalid input value for enum UserStatus: \"OFFLINE\"" 에러가 사라진다.
// 따라서 본 SQL은 의도된 spec 형태(OFFLINE 전이)를 그대로 표현하고, 단위 테스트는
// prisma.$queryRaw 호출 자체를 mock하여 검증한다.

/** stale 판정 임계값 (ms). 클라 heartbeat 60s + 30s 여유 = 90s. */
export const HEARTBEAT_TIMEOUT_MS = 90_000;

/**
 * 사용자 heartbeat 기록. 90s 내 1회 이상 호출되면 stale 판정 회피.
 * - User row가 없는 경우(드물지만 가능: 삭제된 직후) 에러를 흡수하여
 *   heartbeat path 전체를 깨뜨리지 않는다.
 */
export async function recordHeartbeat(userId: string): Promise<void> {
  try {
    await prisma.user.update({
      where: { id: userId },
      data: { lastHeartbeatAt: new Date() },
    });
  } catch (err) {
    // P2025 = Record to update not found. heartbeat path는 best-effort.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      return;
    }
    // 기타 에러도 swallow — heartbeat 실패가 socket을 끊으면 안 됨.
    // eslint-disable-next-line no-console
    console.warn('[presence-heartbeat] recordHeartbeat failed', { userId, err });
  }
}

/**
 * 90s 넘게 heartbeat 없는 ONLINE/IDLE 사용자를 OFFLINE으로 전이.
 * 수동 상태(DND/INVISIBLE)는 보존한다 — 사용자가 명시적으로 고른 상태이고, 특히 DND는
 * 오프라인(앱 종료) 상태에서도 푸시 억제 판정에 쓰이므로 sweep이 덮으면 안 된다.
 * 전이된 각 userId에 대해 dwell sessions를 모두 close.
 *
 * 반환:
 *  - transitioned: status가 OFFLINE으로 변경된 user 수
 *  - closedDwells: closeAllForUser가 close한 dwell row 총합
 *
 * 원자성: UPDATE ... RETURNING으로 한 트랜잭션 내에서 후보 추출 + 전이 수행.
 * 다음 cron tick(또는 동시 호출)에서 같은 user를 다시 잡지 않도록 status를 갱신한 row만 반환.
 */
export async function sweepStalePresence(): Promise<{
  transitioned: number;
  closedDwells: number;
}> {
  // ms 단위 cutoff을 그대로 SQL parameter로 넘긴다.
  // status_updated_at은 schema 추가 후 채워질 컬럼이므로 동일 SQL에서 함께 set.
  // ONLINE/IDLE만 전환 — DND/INVISIBLE은 수동 상태라 보존(DND는 오프라인 푸시 억제에 쓰임).
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    UPDATE "users"
       SET "status" = 'OFFLINE'::"UserStatus",
           "status_updated_at" = NOW()
     WHERE "status" IN ('ONLINE'::"UserStatus", 'IDLE'::"UserStatus")
       AND ("last_heartbeat_at" IS NULL
            OR "last_heartbeat_at" < NOW() - (${HEARTBEAT_TIMEOUT_MS}::int || ' milliseconds')::interval)
     RETURNING "id"
  `;

  let closedDwells = 0;
  for (const { id } of rows) {
    // 한 사용자 dwell 마감 실패가 나머지 사용자 처리를 막지 않게(이미 OFFLINE 전환 완료).
    // 못 닫은 세션은 다음 orphan cleanup이 보완한다.
    try {
      closedDwells += await closeAllForUser(id, 'heartbeat_timeout');
    } catch (err) {
      console.error('[presence-heartbeat] closeAllForUser 실패 user=' + id, err);
    }
  }

  return { transitioned: rows.length, closedDwells };
}
