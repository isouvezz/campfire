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

// 대상 오프라인 등으로 응답 없이 남은 PENDING 행이 목록에서 "대기 중"으로 영구 누적되는 것을 막는다.
const STALE_PENDING_MINUTES = 10;

export async function runMonitorClipCleanup(): Promise<{ deleted: number; staled: number; cutoff: string }> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const result = await prisma.monitorClip.deleteMany({
    where: { requestedAt: { lt: cutoff } },
  });
  // 미응답 PENDING → FAILED 전이(매니저 클라 타임아웃은 25초지만 DB 행은 그대로 남기 때문).
  const staleCutoff = new Date(Date.now() - STALE_PENDING_MINUTES * 60 * 1000);
  const staled = await prisma.monitorClip.updateMany({
    where: { status: 'PENDING', requestedAt: { lt: staleCutoff } },
    data: { status: 'FAILED' },
  });
  // eslint-disable-next-line no-console
  console.log(`[monitor-clip-cleanup] deleted ${result.count} (>${RETENTION_DAYS}d), staled ${staled.count} PENDING (>${STALE_PENDING_MINUTES}m)`);
  return { deleted: result.count, staled: staled.count, cutoff: cutoff.toISOString() };
}
