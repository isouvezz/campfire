import type { Server } from 'socket.io';
import { isCaptureActiveNow, type CaptureScheduleRule, type CaptureExclusion } from '@campfire/shared';
import { registerCron } from '../lib/cron-registry.js';
import { prisma } from '../lib/prisma.js';

interface ClassCaptureRow {
  id: string;
  cameraCaptureSchedule: unknown;
  cameraCaptureExcludeHolidays: boolean;
  cameraCaptureManualHolidays: unknown;
}

/** enabled 클래스 중 지금(KST) 스케줄 활성인 id만. 순수 함수(테스트용). */
export function selectActiveClassIds(classes: ClassCaptureRow[], nowUtc: Date): string[] {
  return classes
    .filter((c) =>
      isCaptureActiveNow(
        (c.cameraCaptureSchedule ?? []) as CaptureScheduleRule[],
        !!c.cameraCaptureExcludeHolidays,
        (c.cameraCaptureManualHolidays ?? []) as (string | CaptureExclusion)[],
        nowUtc,
      ),
    )
    .map((c) => c.id);
}

/**
 * 카메라 자동 캡쳐 trigger — 매 10분 KST 06:00~23:50.
 * enabled+스케줄 활성 클래스만 추려 activeClassIds와 함께 broadcast.
 * spec: docs/superpowers/specs/2026-05-31-camera-capture-schedule-design.md
 */
export async function initCameraCaptureTrigger(io: Server): Promise<void> {
  await registerCron({
    name: 'camera-capture-trigger',
    expression: '0,10,20,30,40,50 6-23 * * *',
    description: '카메라 자동 캡쳐 — 매 10분 KST 06:00-23:50, 클래스별 스케줄 평가',
    fn: async () => {
      const now = new Date();
      const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
      const jobId = `cap-${kst.toISOString().slice(0, 16).replace(/[-T:]/g, '')}`;
      const classes = await prisma.class.findMany({
        where: { cameraCaptureEnabled: true },
        select: {
          id: true,
          cameraCaptureSchedule: true,
          cameraCaptureExcludeHolidays: true,
          cameraCaptureManualHolidays: true,
        },
      });
      const activeClassIds = selectActiveClassIds(classes as ClassCaptureRow[], now);
      if (activeClassIds.length === 0) {
        return { jobId, activeClasses: 0 };
      }
      io.emit('camera:capture-request', { jobId, timestamp: now.toISOString(), activeClassIds });
      // eslint-disable-next-line no-console
      console.log(`[camera-capture] emitted jobId=${jobId} activeClasses=${activeClassIds.length}`);
      return { jobId, activeClasses: activeClassIds.length };
    },
  });
  // eslint-disable-next-line no-console
  console.log('[camera-capture] registered every 10min KST 06:00-23:50 (per-class schedule)');
}
