import { prisma } from '../prisma.js';
import type { PushPayload } from './payload.js';
import { sendFcm, sendApns } from './send.js';

/** 대상 유저의 모든 기기에 푸시. 무효 토큰은 DB에서 정리. badge=미읽음 수. */
export async function sendPushToUser(userId: string, payload: PushPayload, badge: number): Promise<void> {
  const tokens = await prisma.deviceToken.findMany({ where: { userId }, select: { token: true, platform: true } });
  if (tokens.length === 0) return;
  const ios = tokens.filter((t) => t.platform === 'IOS').map((t) => t.token);
  const android = tokens.filter((t) => t.platform === 'ANDROID').map((t) => t.token);
  const [invalidA, invalidI] = await Promise.all([
    sendFcm(android, payload, badge).catch((e) => { console.error('[push:fcm]', e); return []; }),
    sendApns(ios, payload, badge).catch((e) => { console.error('[push:apns]', e); return []; }),
  ]);
  const invalid = [...invalidA, ...invalidI];
  if (invalid.length) await prisma.deviceToken.deleteMany({ where: { token: { in: invalid } } });
}
