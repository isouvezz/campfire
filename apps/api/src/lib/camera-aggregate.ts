import { parseUserId } from './livekit-identity.js';

/** LiveKit participant 1명의 카메라 가시 상태 입력 (identity + 카메라 ON 여부). */
export interface ParticipantCamera {
  identity: string;
  cameraOn: boolean;
}

/**
 * identity별 카메라 상태 → userId별 집계.
 * 멀티디바이스: 한 userId의 여러 identity(publisher/viewer 등) 중 **하나라도 ON이면 ON**.
 */
export function aggregateCameraByUser(participants: ParticipantCamera[]): Map<string, boolean> {
  const byUser = new Map<string, boolean>();
  for (const p of participants) {
    const userId = parseUserId(p.identity);
    byUser.set(userId, (byUser.get(userId) ?? false) || p.cameraOn);
  }
  return byUser;
}

/** 임계 알림 판정에 필요한 최소 상태. */
export interface CameraAlertState {
  isOn: boolean;
  lastOffAt: Date | null;
  alertedAt: Date | null;
}

/**
 * 임계 초과 알림을 보내야 하는지.
 * - 카메라 OFF + lastOffAt 존재 + (now - lastOffAt) >= 임계 + 아직 미알림(alertedAt null).
 * ON 복귀 시 호출측에서 alertedAt=null로 리셋하므로, 재발생 시 다시 1회 알림.
 */
export function shouldAlert(state: CameraAlertState, thresholdSec: number, now: Date): boolean {
  if (state.isOn) return false;
  if (!state.lastOffAt) return false;
  if (state.alertedAt) return false;
  const offMs = now.getTime() - state.lastOffAt.getTime();
  return offMs >= thresholdSec * 1000;
}

/** OFF 경과 분 (조회/메시지 표시용). lastOffAt 없으면 0. */
export function offMinutes(lastOffAt: Date | null, now: Date): number {
  if (!lastOffAt) return 0;
  return Math.floor((now.getTime() - lastOffAt.getTime()) / 60000);
}
