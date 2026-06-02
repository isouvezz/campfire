import { prisma } from '../prisma.js';
import type { PushPayload } from './payload.js';
import { sendFcm, sendApns } from './send.js';

/**
 * 여러 유저의 모든 기기에 푸시(배치). device_tokens를 `userId in [...]`로 **한 번에** 조회해
 * @all 같은 대량 멘션에서도 토큰 조회 쿼리가 1회(수신자 수와 무관). 무효 토큰은 정리.
 * badge는 유저별(badgeByUser)이며 없으면 1.
 */
export async function sendPushToUsers(
  userIds: string[],
  payload: PushPayload,
  badgeByUser?: Map<string, number>,
): Promise<void> {
  if (userIds.length === 0) return;

  // 방해금지(DND)인 유저는 푸시 발송 제외 — User.status는 서버 영속 상태라 발송 단에서 존중한다.
  // DND만 차단: IDLE(자동 자리비움)·INVISIBLE은 제외 대상 아님(본인 알림은 받아야 함).
  // 안읽음/뱃지 카운트는 호출 측에서 그대로 누적되며, 여기선 '알림 발송'만 억제한다.
  const dndUsers = await prisma.user.findMany({
    where: { id: { in: userIds }, status: 'DND' },
    select: { id: true },
  });
  const dndSet = new Set(dndUsers.map((u) => u.id));
  const targetIds = dndSet.size > 0 ? userIds.filter((id) => !dndSet.has(id)) : userIds;
  if (targetIds.length === 0) return;

  const rows = await prisma.deviceToken.findMany({
    where: { userId: { in: targetIds } },
    select: { userId: true, token: true, platform: true },
  });
  if (rows.length === 0) return;

  // 유저별 토큰 그룹 — 유저마다 badge가 다를 수 있어 유저 단위로 발송(DB 조회는 위 1회).
  const byUser = new Map<string, { ios: string[]; android: string[] }>();
  for (const r of rows) {
    const g = byUser.get(r.userId) ?? { ios: [], android: [] };
    (r.platform === 'IOS' ? g.ios : g.android).push(r.token);
    byUser.set(r.userId, g);
  }

  const invalidLists = await Promise.all(
    [...byUser.entries()].flatMap(([userId, g]) => {
      const badge = badgeByUser?.get(userId) ?? 1;
      return [
        sendFcm(g.android, payload, badge).catch((e) => { console.error('[push:fcm]', e); return []; }),
        sendApns(g.ios, payload, badge).catch((e) => { console.error('[push:apns]', e); return []; }),
      ];
    }),
  );
  const invalid = invalidLists.flat();
  if (invalid.length) await prisma.deviceToken.deleteMany({ where: { token: { in: invalid } } });
}

/** 단일 유저 푸시(배치 함수에 위임). badge=미읽음 수. */
export async function sendPushToUser(userId: string, payload: PushPayload, badge: number): Promise<void> {
  return sendPushToUsers([userId], payload, new Map([[userId, badge]]));
}
