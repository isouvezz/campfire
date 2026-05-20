import type { Server } from 'socket.io';
import { registerCron } from '../lib/cron-registry.js';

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
    fn: () => {
      const now = new Date();
      const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
      const jobId = `cap-${kst.toISOString().slice(0, 16).replace(/[-T:]/g, '')}`;
      io.emit('camera:capture-request', { jobId, timestamp: now.toISOString() });
      // eslint-disable-next-line no-console
      console.log(`[camera-capture] trigger emitted jobId=${jobId} sockets=${io.sockets.sockets.size}`);
      return { jobId, sockets: io.sockets.sockets.size };
    },
  });
  // eslint-disable-next-line no-console
  console.log('[camera-capture] registered every 10min KST 08:00-19:50');
}
