import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';

/** 모니터 클립 보존 정책 — DB row 정리(OCI object는 monitor-clips/ prefix Lifecycle로 자동 삭제). */
const RETENTION_DAYS = 90;

export async function initMonitorClipCleanupScheduler(): Promise<void> {
  await registerCron({
    name: 'monitor-clip-cleanup',
    expression: '40 3 * * *', // capture-cleanup(03:30) 직후
    description: `모니터 클립 ${RETENTION_DAYS}일 보존 (DB row 정리)`,
    fn: runMonitorClipCleanup,
  });
  // eslint-disable-next-line no-console
  console.log(`[monitor-clip-cleanup] registered daily 03:40 KST (retention ${RETENTION_DAYS}d)`);
}

// 대상 오프라인·앱 종료 등으로 응답 없이 남은 PENDING 행을 삭제(목록에 "대기 중"으로 남지 않게).
// 매니저 클라 타임아웃 시 즉시 삭제하지만, 매니저가 먼저 이탈한 경우의 잔여분을 정리한다.
const STALE_PENDING_MINUTES = 10;

export async function runMonitorClipCleanup(): Promise<{ deleted: number; stalePendingDeleted: number; cutoff: string }> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const result = await prisma.monitorClip.deleteMany({
    where: { requestedAt: { lt: cutoff } },
  });
  const staleCutoff = new Date(Date.now() - STALE_PENDING_MINUTES * 60 * 1000);
  const stale = await prisma.monitorClip.deleteMany({
    where: { status: 'PENDING', requestedAt: { lt: staleCutoff } },
  });
  // eslint-disable-next-line no-console
  console.log(`[monitor-clip-cleanup] deleted ${result.count} (>${RETENTION_DAYS}d), deleted ${stale.count} stale PENDING (>${STALE_PENDING_MINUTES}m)`);
  return { deleted: result.count, stalePendingDeleted: stale.count, cutoff: cutoff.toISOString() };
}
