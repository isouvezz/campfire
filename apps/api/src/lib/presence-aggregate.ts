// 멀티 디바이스 presence 집계 — 순수 로직(상태/소켓 비의존). presence-handler가 사용.
//
// 정책(오너 승인 2026-06-04):
// - ONLINE/IDLE = 자동(활동·얼굴). "한 기기라도 ONLINE이면 ONLINE" (online wins).
// - DND/INVISIBLE = 수동 의도. 유저 단위 override로 자동 집계보다 우선.
// - 수동 ONLINE = override 해제(자동으로 복귀). INVISIBLE은 한 기기라도 켜면 계정 전체.

export type AutoStatus = 'ONLINE' | 'IDLE';
export type ManualOverride = 'IDLE' | 'DND' | 'INVISIBLE' | null;
export type EffectiveStatus = 'ONLINE' | 'IDLE' | 'DND' | 'INVISIBLE';

/**
 * 자동 상태 집계 — 한 기기라도 ONLINE이면 ONLINE, 아니면 IDLE, 기기 없으면 null.
 */
export function aggregateAuto(autoStatuses: readonly AutoStatus[]): AutoStatus | null {
  if (autoStatuses.length === 0) return null;
  return autoStatuses.includes('ONLINE') ? 'ONLINE' : 'IDLE';
}

/**
 * 유효 상태 = 수동 override 우선, 없으면 자동 집계.
 * 연결된 기기가 하나도 없으면(자동 빈 배열) ONLINE으로 폴백(호출측에서 보통 disconnect로 offline 처리).
 */
export function computeEffectiveStatus(
  manualOverride: ManualOverride,
  autoStatuses: readonly AutoStatus[],
): EffectiveStatus {
  if (manualOverride) return manualOverride;
  return aggregateAuto(autoStatuses) ?? 'ONLINE';
}

/** 다른 사용자에게 보이는 broadcast 상태(소문자). INVISIBLE은 offline으로 가린다. */
export function toBroadcastStatus(effective: EffectiveStatus): 'online' | 'idle' | 'dnd' | 'offline' {
  return effective === 'INVISIBLE' ? 'offline' : (effective.toLowerCase() as 'online' | 'idle' | 'dnd');
}

/** 'ONLINE'|'IDLE' 같은 자동 상태 문자열인지 검사(대문자 기준). */
export function isAutoStatus(s: string): s is AutoStatus {
  return s === 'ONLINE' || s === 'IDLE';
}
