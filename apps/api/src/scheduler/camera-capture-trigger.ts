import type { Server } from 'socket.io';
import { registerCron } from '../lib/cron-registry.js';
import { resolveOffReports } from '../lib/camera-off-resolve.js';

/**
 * 카메라 자동 캡쳐 trigger — 매 10분(00,10,20,30,40,50분), KST 08:00~19:50.
 * 모든 active socket 사용자에게 'camera:capture-request' broadcast.
 *
 * spec: docs/superpowers/specs/2026-05-20-camera-captures.md
 */
export async function initCameraCaptureTrigger(io: Server): Promise<void> {
  await registerCron({
    name: 'camera-capture-trigger',
    expression: '0,10,20,30,40,50 8-19 * * *',
    description: '카메라 자동 캡쳐 — 매 10분 KST 08:00-19:50',
    fn: async () => {
      const now = new Date();
      const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
      const jobId = `cap-${kst.toISOString().slice(0, 16).replace(/[-T:]/g, '')}`;
      // 새 capture 요청 전, 직전 cycle OFF 보고 resolve (현재 jobId 제외 — 아직 보고 없음).
      // grace = 다음 trigger까지의 1 interval → 느린 캡쳐 업로드도 그 안에 도착해 race-safe.
      const resolved = await resolveOffReports(io, jobId).catch((err) => {
        console.error('[camera-capture] resolveOffReports failed:', err);
        return { alerted: 0 };
      });
      io.emit('camera:capture-request', { jobId, timestamp: now.toISOString() });
      // eslint-disable-next-line no-console
      console.log(`[camera-capture] trigger emitted jobId=${jobId} sockets=${io.sockets.sockets.size} resolvedAlerts=${resolved.alerted}`);
      return { jobId, sockets: io.sockets.sockets.size, alerted: resolved.alerted };
    },
  });
  // eslint-disable-next-line no-console
  console.log('[camera-capture] registered every 10min KST 08:00-19:50');
}
