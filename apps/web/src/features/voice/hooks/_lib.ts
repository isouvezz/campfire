// Pure helpers extracted from useVoiceChannel so the participant-state map
// building, polling-result aggregation, error message extraction, and
// token-refresh delay computation can be unit-tested without React state,
// fetch, or LiveKit room events.
//
// Why: 음성 채널은 LiveKit room의 `voice-participant-states` 이벤트와 30초 폴링 두 채널에서
// 데이터를 받아 Map<channelId, Participant[]>로 합치는데, 헬퍼가 인라인이면 (a) 같은 사용자가
// 두 번 fan-in되거나 (b) participantStates가 stale 상태로 남아 마이크 인디케이터가 틀리는
// 문제가 났었다. 그래서 데이터 변환은 모두 _lib로 분리해 fan-in 동작을 명시적으로 테스트한다.

export interface Participant {
  userId: string;
  userName: string;
  avatarUrl?: string | null;
}

interface ParticipantStateInput {
  identity: string;
  isMicrophoneEnabled: boolean;
  isSpeaking: boolean;
}

export interface ParticipantUiState {
  isMuted: boolean;
  isSpeaking: boolean;
}

/**
 * LiveKit `voice-participant-states` 이벤트 detail을 UI용 Map으로 변환.
 * isMicrophoneEnabled의 negation = isMuted (마이크가 켜져 있으면 unmuted) — 이 변환은 한 군데에서만
 * 일어나야 인디케이터 의미가 일관된다.
 */
export function parseParticipantStates(states: readonly ParticipantStateInput[]): Map<string, ParticipantUiState> {
  const map = new Map<string, ParticipantUiState>();
  for (const s of states) {
    map.set(s.identity, { isMuted: !s.isMicrophoneEnabled, isSpeaking: s.isSpeaking });
  }
  return map;
}

/**
 * 폴링 결과(`{id, data}[]`)를 Map<channelId, Participant[]>로 모은다.
 * 동일 channelId가 여러 번 들어오면 마지막이 이긴다 — 정상 흐름에서는 unique하지만 race로
 * fan-in되어도 안전한 last-write-wins 시맨틱을 보장한다.
 */
export function buildParticipantsMap(results: readonly { id: string; data: Participant[] }[]): Map<string, Participant[]> {
  const map = new Map<string, Participant[]>();
  for (const r of results) {
    map.set(r.id, r.data);
  }
  return map;
}

/** 음성 채널 join 응답 에러 메시지 추출 — null/undefined도 안전. */
export function extractJoinError(json: unknown, fallback = '화상 채널 참여 실패'): string {
  if (json && typeof json === 'object' && 'error' in json) {
    const err = (json as { error?: { message?: unknown } }).error;
    if (err && typeof err === 'object' && typeof err.message === 'string' && err.message.length > 0) {
      return err.message;
    }
  }
  return fallback;
}

/** LiveKit 토큰 TTL 4시간(14_400_000ms) — 단일 출처로 묶어 magic number 분산을 막는다. */
export const VOICE_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;

/**
 * 토큰 만료(TTL=4h) 30분 전에 갱신해 끊김을 방지. TTL이 30분 이하인 비정상 케이스에선
 * 즉시(0ms) 갱신을 trigger해 끊기기 전에 리프레시 시도.
 */
export function getTokenRefreshDelayMs(ttlMs: number = VOICE_TOKEN_TTL_MS): number {
  const buffer = 30 * 60 * 1000; // 30분
  return Math.max(0, ttlMs - buffer);
}

/** 폴링 jitter (0~5000ms) — 동시 폴링 thundering herd 방지를 위한 최대값 정의. */
export const POLLING_JITTER_MAX_MS = 5000;
/** 기본 폴링 주기 — 30초. */
export const POLLING_BASE_INTERVAL_MS = 30000;

/** 0~max 사이 정수 ms — 폴링 간격에 더해 동시 호출이 분산되도록 한다. */
export function computePollingJitterMs(max: number = POLLING_JITTER_MAX_MS, random: () => number = Math.random): number {
  return Math.floor(random() * max);
}
