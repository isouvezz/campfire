// Pure helpers extracted from VoiceRoom.tsx — track filtering, participant
// state serialization, and device label fallback. Extracted so the same
// boundary logic can be unit-tested without a real LiveKit room or DOM.
//
// Why: VoiceRoom는 (1) ParticipantStateMonitor의 useEffect deps key, (2) ScreenShare 트랙
// 필터, (3) 장비 드롭다운 라벨 폴백을 인라인으로 갖고 있었다. 인라인 상태에서는
// (a) deps key 빌더가 stale 형식으로 바뀌어도 컴파일이 통과해 마이크 인디케이터가 stale로
// 남거나, (b) ScreenShare가 막 시작/종료되는 race에서 isSubscribed=undefined인 트랙이
// 그리드에 잠시 검은 타일로 보이는 회귀가 났었다. 이 변환은 모두 _lib로 모아 boundary
// (빈 label, deviceId 짧음, isSubscribed=undefined, 빈 states 배열)를 명시적으로 회귀
// 테스트한다.

/** LiveKit `Track.Source.ScreenShare` 값과 일치하는 string literal — _lib는 livekit-client에
 *  의존하지 않도록 기본값을 inline 보유하되, 호출 측에서 enum 값을 그대로 넘기면 그 값을 사용. */
export const VOICE_SCREEN_SHARE_SOURCE = 'screen_share';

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

export interface FilterableTrack {
  source: string;
  publication?: { isSubscribed?: boolean };
}

/**
 * 그리드 표시 트랙 필터 — Camera 등 비-ScreenShare 트랙은 항상 통과,
 * ScreenShare 트랙은 publication.isSubscribed가 명시적으로 true일 때만 포함.
 *
 * Why: 화면 공유가 막 시작/종료되는 race 구간에서 useTracks가 잠깐 isSubscribed=undefined인
 * ScreenShare 트랙을 반환할 수 있다. 그대로 그리드에 그리면 검은 빈 타일이 보였다가
 * 사라지므로, isSubscribed가 truthy일 때만 그리드에 포함한다.
 */
export function filterVoiceGridTracks<T extends FilterableTrack>(
  tracks: readonly T[],
  screenShareSource: string = VOICE_SCREEN_SHARE_SOURCE,
): T[] {
  return tracks.filter(
    (t) => t.source !== screenShareSource || t.publication?.isSubscribed === true,
  );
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
