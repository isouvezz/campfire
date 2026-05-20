import cron from 'node-cron';
import type { Server } from 'socket.io';

/**
 * 카메라 자동 캡쳐 trigger — 매 10분(00,10,20,30,40,50분), KST 08:00~19:50.
 * 모든 active socket 사용자에게 'camera:capture-request' broadcast.
 *
 * jobId는 KST 기준 YYYYMMDDHHMM 문자열 — 클라이언트가 multi-tab 중복 응답
 * 막을 때 사용 (서버는 (userId, jobId) unique로 dedupe).
 *
 * 카메라 OFF / 미인증 / 권한 없는 사용자는 클라이언트 자체에서 skip.
 *
 * spec: docs/superpowers/specs/2026-05-20-camera-captures.md
 */
export function initCameraCaptureTrigger(io: Server): void {
  // 매 10분 정각, 08-19시 KST. node-cron timezone 옵션 사용.
  cron.schedule('0,10,20,30,40,50 8-19 * * *', () => {
    const now = new Date();
    const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    const jobId = `cap-${kst.toISOString().slice(0, 16).replace(/[-T:]/g, '')}`;
    io.emit('camera:capture-request', { jobId, timestamp: now.toISOString() });
    // eslint-disable-next-line no-console
    console.log(`[camera-capture] trigger emitted jobId=${jobId} sockets=${io.sockets.sockets.size}`);
  }, {
    timezone: 'Asia/Seoul',
  });
  // eslint-disable-next-line no-console
  console.log('[camera-capture] scheduled every 10min KST 08:00-19:50');
}
