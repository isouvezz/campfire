import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';

/**
 * 라운지 채팅 30일 보존 정책.
 * 매일 03:00 KST 에 createdAt < 30일 이전 메시지를 hard delete.
 * soft-deleted(deletedAt != null) 포함 — 어차피 30일이면 동시에 사라져도 무방.
 */
export async function initLoungeChatCleanupScheduler(): Promise<void> {
  await registerCron({
    name: 'lounge-chat-cleanup',
    expression: '0 3 * * *',
    description: '라운지 채팅 30일 보존 (createdAt < 30일 hard delete)',
    fn: runCleanup,
  });
  // eslint-disable-next-line no-console
  console.log('[lounge-cleanup] registered daily 03:00 KST');
}

export async function runCleanup(): Promise<{ deleted: number; cutoff: string }> {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const result = await prisma.loungeMessage.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  // eslint-disable-next-line no-console
  console.log(`[lounge-cleanup] deleted ${result.count} messages older than ${cutoff.toISOString()}`);
  return { deleted: result.count, cutoff: cutoff.toISOString() };
}
