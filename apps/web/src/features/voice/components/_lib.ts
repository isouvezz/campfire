// Pure helpers extracted from VoiceRoom.tsx — participant state serialization
// and device label fallback. Extracted so the same boundary logic can be
// unit-tested without a real LiveKit room or DOM.

export interface VoiceParticipantStateInput {
  identity: string;
  isMicrophoneEnabled: boolean;
  isSpeaking: boolean;
}

export interface VoiceParticipantState {
  identity: string;
  isMicrophoneEnabled: boolean;
  isSpeaking: boolean;
}

/**
 * 화면공유 스테이지의 포커스 대상(sid)을 결정한다.
 * - 현재 포커스가 여전히 공유 목록에 있으면 유지(사용자가 고른 화면 보존).
 * - 없으면(또는 미설정) 목록의 *마지막*(가장 최근 추가) 항목으로 자동 포커스.
 * - 공유가 없으면 null.
 *
 * Why: useTracks가 반환하는 순서는 LiveKit이 트랙을 추가한 순서를 따르므로, 마지막 항목을
 * "가장 최근 공유"로 간주해 클릭 없이도 새 공유가 자동으로 크게 뜨게 한다.
 */
export function pickFocusedScreenShare(
  sids: readonly string[],
  currentFocused: string | null,
): string | null {
  if (sids.length === 0) return null;
  if (currentFocused && sids.includes(currentFocused)) return currentFocused;
  return sids[sids.length - 1] ?? null;
}

/** 화면공유 더블클릭 시 video(없으면 컨테이너)를 브라우저 fullscreen으로. */
export async function toggleScreenShareFullscreen(container: HTMLElement | null): Promise<void> {
  if (!container) return;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    const target = container.querySelector('video') ?? container;
    if (target.requestFullscreen) await target.requestFullscreen();
  } catch (err) {
    console.warn('[fullscreen] toggle failed', err);
  }
}

/**
 * ParticipantStateMonitor가 useEffect deps로 사용하는 안정된 key.
 * 동일 입력이면 동일 문자열이 반환되고, identity / isMic / isSpeaking 중 하나라도
 * 바뀌면 key가 달라져 useEffect가 재실행된다 — 형식: `identity:isMicEn:isSpeaking|...`.
 *
 * 빈 배열은 빈 문자열을 반환 — useEffect deps로 안전한 stable string.
 */
export function buildParticipantStatesKey(states: readonly VoiceParticipantStateInput[]): string {
  return states.map((p) => `${p.identity}:${p.isMicrophoneEnabled}:${p.isSpeaking}`).join('|');
}

/**
 * LiveKit participants 배열을 외부 dispatch 페이로드 형태로 변환 — identity·mic·speaking만 추려
 * `voice-participant-states` CustomEvent의 detail로 보낸다.
 *
 * 입력 객체에 다른 필드가 있어도 무시 — readonly + 명시적 픽이라 stale shape이 새지 않는다.
 */
export function mapVoiceParticipantStates(
  participants: readonly VoiceParticipantStateInput[],
): VoiceParticipantState[] {
  return participants.map((p) => ({
    identity: p.identity,
    isMicrophoneEnabled: p.isMicrophoneEnabled,
    isSpeaking: p.isSpeaking,
  }));
}

/**
 * 장비 라벨이 비어 있을 때 사용할 폴백 — `${kind 라벨} ${deviceId 처음 8자}`.
 * deviceId가 8자 미만이면 그대로 잘리는 substring 시맨틱을 사용해 누락된 권한 케이스에서도
 * 빈 문자열이 노출되지 않게 한다.
 */
export function getDeviceFallbackLabel(kind: MediaDeviceKind, deviceId: string): string {
  const prefix = kind === 'audioinput' ? '마이크' : '카메라';
  return `${prefix} ${deviceId.slice(0, 8)}`;
}

/**
 * 장비 enumerate 결과를 kind 일치 + deviceId 존재로 필터.
 *
 * deviceId가 빈 문자열인 항목은 권한 미부여 상태에서 브라우저가 placeholder로 반환하는
 * "default" 슬롯이므로 드롭다운에서 제외한다 — 누르면 selectDevice가 빈 id로 트랙을 바꿔
 * 끊김이 발생할 수 있다.
 */
export function filterEnumeratedDevices(
  devices: readonly MediaDeviceInfo[],
  kind: MediaDeviceKind,
): MediaDeviceInfo[] {
  return devices.filter((d) => d.kind === kind && !!d.deviceId);
}

/** 볼륨을 0~1로 클램프. 비수치(NaN/undefined)는 기본 1. */
export function clampVolume(v: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return 1;
  return Math.max(0, Math.min(1, v));
}

export type StateTone = 'idle' | 'pending' | 'ok' | 'warn' | 'bad';

/** LiveKit ConnectionState 문자열 → 표시 라벨/톤. */
export function connectionStateLabel(state: string): { text: string; tone: StateTone } {
  switch (state) {
    case 'connecting': return { text: '연결 중…', tone: 'pending' };
    case 'connected': return { text: '연결됨', tone: 'ok' };
    case 'reconnecting':
    case 'signalReconnecting': return { text: '재연결 중…', tone: 'warn' };
    case 'disconnected': return { text: '연결 끊김', tone: 'bad' };
    default: return { text: '', tone: 'idle' };
  }
}

/** LiveKit ConnectionQuality 문자열 → 톤. */
export function connectionQualityTone(q: string): StateTone {
  switch (q) {
    case 'excellent':
    case 'good': return 'ok';
    case 'poor': return 'warn';
    case 'lost': return 'bad';
    default: return 'idle';
  }
}
