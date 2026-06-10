/** 매니저 온디맨드 모니터 클립 — 출석 캡쳐(captures/)와 분리된 OCI prefix·상수. */

export const MONITOR_CLIP_DURATION_MS = 5000;
export const MONITOR_CLIP_MAX_BYTES = 20_000_000;
export const MONITOR_CLIP_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

export type MonitorClipStatusValue = 'PENDING' | 'READY' | 'CAMERA_OFF' | 'FAILED';

/** OCI object key: monitor-clips/{classId}/{YYYY-MM-DD KST}/{userId}/{requestId}.webm */
export function monitorClipKey(classId: string, userId: string, requestId: string, at: Date): string {
  const kst = new Date(at.getTime() + 9 * 60 * 60 * 1000);
  const ymd = kst.toISOString().slice(0, 10);
  return `monitor-clips/${classId}/${ymd}/${userId}/${requestId}.webm`;
}
