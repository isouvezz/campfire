import cron from 'node-cron';
import { prisma } from '../lib/prisma.js';

/**
 * 라운지 채팅 30일 보존 정책.
 * 매일 03:00 KST (UTC 18:00) 에 createdAt < 30일 이전 메시지를 hard delete.
 * soft-deleted(deletedAt != null) 포함 — 어차피 30일이면 동시에 사라져도 무방.
 */
export function initLoungeChatCleanupScheduler(): void {
  // 매일 18:00 UTC = 03:00 KST
  cron.schedule('0 18 * * *', () => { void runCleanup(); }, {
    timezone: 'UTC',
  });
  // eslint-disable-next-line no-console
  console.log('[lounge-cleanup] scheduled daily at 03:00 KST');
}

export async function runCleanup(): Promise<number> {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  try {
    const result = await prisma.loungeMessage.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
    // eslint-disable-next-line no-console
    console.log(`[lounge-cleanup] deleted ${result.count} messages older than ${cutoff.toISOString()}`);
    return result.count;
  } catch (err) {
    console.error('[lounge-cleanup] cleanup failed:', err);
    return 0;
  }
}
