import cron from 'node-cron';
import { prisma } from '../lib/prisma.js';

/**
 * 카메라 캡쳐 6개월 보관 정책 — DB row만 정리 (OCI object는 Lifecycle Policy로 자동 삭제).
 * 매일 03:30 KST 1회 실행 (lounge-cleanup 03:00 KST 직후, 부하 시점 분산).
 *
 * spec: docs/superpowers/specs/2026-05-20-camera-captures.md
 */
const RETENTION_DAYS = 180;

export function initCaptureCleanupScheduler(): void {
  cron.schedule('30 3 * * *', () => { void runCleanup(); }, {
    timezone: 'Asia/Seoul',
  });
  // eslint-disable-next-line no-console
  console.log(`[capture-cleanup] scheduled daily 03:30 KST (retention ${RETENTION_DAYS}d)`);
}

export async function runCleanup(): Promise<number> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  try {
    const result = await prisma.capture.deleteMany({
      where: { capturedAt: { lt: cutoff } },
    });
    // eslint-disable-next-line no-console
    console.log(`[capture-cleanup] deleted ${result.count} captures older than ${cutoff.toISOString()}`);
    return result.count;
  } catch (err) {
    console.error('[capture-cleanup] cleanup failed:', err);
    return 0;
  }
}
