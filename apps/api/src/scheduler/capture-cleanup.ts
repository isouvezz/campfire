import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';

/**
 * 카메라 캡쳐 6개월 보관 정책 — DB row만 정리 (OCI object는 Lifecycle Policy로 자동 삭제).
 * 매일 03:30 KST 1회 실행 (lounge-cleanup 03:00 KST 직후, 부하 시점 분산).
 *
 * spec: docs/superpowers/specs/2026-05-20-camera-captures.md
 */
const RETENTION_DAYS = 180;

export async function initCaptureCleanupScheduler(): Promise<void> {
  await registerCron({
    name: 'capture-cleanup',
    expression: '30 3 * * *',
    description: `카메라 캡쳐 ${RETENTION_DAYS}일 보존 (DB row 정리, OCI는 Lifecycle로 자동 삭제)`,
    fn: runCleanup,
  });
  // eslint-disable-next-line no-console
  console.log(`[capture-cleanup] registered daily 03:30 KST (retention ${RETENTION_DAYS}d)`);
}

export async function runCleanup(): Promise<{ deleted: number; cutoff: string }> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const result = await prisma.capture.deleteMany({
    where: { capturedAt: { lt: cutoff } },
  });
  // eslint-disable-next-line no-console
  console.log(`[capture-cleanup] deleted ${result.count} captures older than ${cutoff.toISOString()}`);
  return { deleted: result.count, cutoff: cutoff.toISOString() };
}
