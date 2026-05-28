// 얼굴 presence 결정 — 순수 로직(시간/스토어 비의존). useFacePresence가 사용.

/** 얼굴 연속 미감지가 이 시간 지속되면 자리 비움(IDLE)으로 전환. */
export const FACE_AWAY_MS = 60_000;

/**
 * @param facePresent true=얼굴 감지, false=미감지, null=검출 비활성(카메라 OFF/토글 OFF)
 * @param currentStatus 'online'|'idle'|'dnd'|'invisible'
 * @param awayElapsedMs 미감지 지속 시간(ms) — facePresent=false일 때만 의미
 * @returns 적용할 상태 변경, 없으면 null
 */
export function decideFacePresenceAction(
  facePresent: boolean | null,
  currentStatus: string,
  awayElapsedMs: number,
): 'ONLINE' | 'IDLE' | null {
  // 수동 설정(DND/invisible)은 절대 자동 전환하지 않음.
  if (currentStatus === 'dnd' || currentStatus === 'invisible') return null;
  // 검출 비활성 → 얼굴 구동 안 함(활동 기반 auto-idle에 위임).
  if (facePresent === null) return null;
  if (facePresent) return currentStatus === 'online' ? null : 'ONLINE';
  // 미감지: 1분 지속 시에만 IDLE.
  return awayElapsedMs >= FACE_AWAY_MS && currentStatus !== 'idle' ? 'IDLE' : null;
}
