import { EgressClient } from 'livekit-server-sdk';
import { isOutsideRecordingWindow } from '@campfire/shared';
import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';

interface ActiveRecordingRow {
  id: string;
  egressId: string;
  class: { recordingSchedule: unknown };
}

/** 시간창이 끝난(창 밖) 녹화만. 순수 함수(테스트용). */
export function selectRecordingsToStop(rows: ActiveRecordingRow[], nowUtc: Date): { id: string; egressId: string }[] {
  return rows
    .filter((r) => isOutsideRecordingWindow(r.class?.recordingSchedule, nowUtc))
    .map((r) => ({ id: r.id, egressId: r.egressId }));
}

/**
 * 매 1분 — ACTIVE/STARTING 녹화 중 클래스 시간창이 끝난 것을 자동 종료.
 * stopEgress는 apps/api에서 직접(attendance-probe와 동일하게 LIVEKIT env 사용).
 * DB 최종화(endedAt/status)는 기존 egress_ended webhook(web)이 처리 — endReason 보존.
 */
async function runRecordingScheduleStop(): Promise<{ checked: number; stopped: number }> {
  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];
  const url = process.env['LIVEKIT_URL'] || process.env['LIVEKIT_HOST'];
  if (!apiKey || !apiSecret || !url) {
    // eslint-disable-next-line no-console
    console.warn('[recording-stop] LIVEKIT env missing — skip');
    return { checked: 0, stopped: 0 };
  }

  const rows = await prisma.recording.findMany({
    where: { status: { in: ['STARTING', 'ACTIVE'] } },
    select: { id: true, egressId: true, class: { select: { recordingSchedule: true } } },
  });
  const targets = selectRecordingsToStop(rows as unknown as ActiveRecordingRow[], new Date());
  if (targets.length === 0) return { checked: rows.length, stopped: 0 };

  const client = new EgressClient(url.replace(/^ws/, 'http'), apiKey, apiSecret);
  let stopped = 0;
  for (const t of targets) {
    try {
      await prisma.recording.update({ where: { id: t.id }, data: { endReason: 'SCHEDULE' } });
      await client.stopEgress(t.egressId);
      stopped++;
      // eslint-disable-next-line no-console
      console.log(`[recording-stop] auto-stopped egress=${t.egressId} (schedule end)`);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[recording-stop] stopEgress failed egress=${t.egressId}:`, err instanceof Error ? err.message : String(err));
    }
  }
  return { checked: rows.length, stopped };
}

export async function initRecordingScheduleStop(): Promise<void> {
  await registerCron({
    name: 'recording-schedule-stop',
    expression: '* * * * *',
    description: '강의 녹화 시간창 종료 시 자동 stopEgress (1분)',
    fn: runRecordingScheduleStop,
  });
  // eslint-disable-next-line no-console
  console.log('[recording-stop] registered every 1 min');
}
