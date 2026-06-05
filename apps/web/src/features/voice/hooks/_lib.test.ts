import { describe, expect, it } from 'vitest';
import {
  buildParticipantsMap,
  computePollingJitterMs,
  extractJoinError,
  getTokenRefreshDelayMs,
  parseParticipantStates,
  POLLING_BASE_INTERVAL_MS,
  POLLING_JITTER_MAX_MS,
  VOICE_TOKEN_TTL_MS,
} from './_lib';

describe('parseParticipantStates', () => {
  it('isMicrophoneEnabled의 negation을 isMuted로 매핑', () => {
    const result = parseParticipantStates([
      { identity: 'alice', isMicrophoneEnabled: true, isSpeaking: false },
      { identity: 'bob', isMicrophoneEnabled: false, isSpeaking: true },
    ]);
    expect(result.get('alice')).toEqual({ isMuted: false, isSpeaking: false });
    expect(result.get('bob')).toEqual({ isMuted: true, isSpeaking: true });
  });

  it('빈 입력은 빈 Map (UI는 인디케이터를 모두 비움)', () => {
    expect(parseParticipantStates([]).size).toBe(0);
  });

  it('동일 identity가 중복되면 마지막이 이긴다 (last-write-wins, race 안전)', () => {
    const result = parseParticipantStates([
      { identity: 'alice', isMicrophoneEnabled: true, isSpeaking: false },
      { identity: 'alice', isMicrophoneEnabled: false, isSpeaking: true },
    ]);
    expect(result.size).toBe(1);
    expect(result.get('alice')).toEqual({ isMuted: true, isSpeaking: true });
  });

  it('Map 반환 — 호출 측에서 .get()/.has()로 인덱싱 가능', () => {
    const result = parseParticipantStates([
      { identity: 'a', isMicrophoneEnabled: true, isSpeaking: false },
    ]);
    expect(result).toBeInstanceOf(Map);
    expect(result.has('a')).toBe(true);
    expect(result.has('missing')).toBe(false);
  });
});

describe('buildParticipantsMap', () => {
  it('각 channelId에 해당 Participant[] 매핑', () => {
    const map = buildParticipantsMap([
      { id: 'ch1', data: [{ userId: 'u1', userName: 'Alice' }] },
      { id: 'ch2', data: [{ userId: 'u2', userName: 'Bob' }, { userId: 'u3', userName: 'Carol' }] },
    ]);
    expect(map.get('ch1')).toEqual([{ userId: 'u1', userName: 'Alice' }]);
    expect(map.get('ch2')).toHaveLength(2);
  });

  it('빈 결과는 빈 Map', () => {
    expect(buildParticipantsMap([]).size).toBe(0);
  });

  it('동일 channelId 중복 시 마지막 결과로 덮어쓴다 (last-write-wins)', () => {
    const map = buildParticipantsMap([
      { id: 'ch1', data: [{ userId: 'u1', userName: 'Old' }] },
      { id: 'ch1', data: [{ userId: 'u2', userName: 'New' }] },
    ]);
    expect(map.size).toBe(1);
    expect(map.get('ch1')).toEqual([{ userId: 'u2', userName: 'New' }]);
  });

  it('빈 data 배열도 그대로 매핑된다 (참여자 없음을 명시적으로 0개로 표현)', () => {
    const map = buildParticipantsMap([{ id: 'ch1', data: [] }]);
    expect(map.has('ch1')).toBe(true);
    expect(map.get('ch1')).toEqual([]);
  });

  it('participant의 avatarUrl을 보존한다', () => {
    const map = buildParticipantsMap([
      { id: 'ch1', data: [{ userId: 'u1', userName: '홍길동', avatarUrl: 'https://x/a.png' }] },
    ]);
    expect(map.get('ch1')?.[0]?.avatarUrl).toBe('https://x/a.png');
  });

  it('avatarUrl이 없으면 undefined로 둔다', () => {
    const map = buildParticipantsMap([
      { id: 'ch1', data: [{ userId: 'u1', userName: '홍길동' }] },
    ]);
    expect(map.get('ch1')?.[0]?.avatarUrl).toBeUndefined();
  });
});

describe('extractJoinError', () => {
  it('정상 응답의 error.message를 반환한다', () => {
    expect(extractJoinError({ error: { message: '권한 없음' } })).toBe('권한 없음');
  });

  it('error.message 없으면 한국어 fallback', () => {
    expect(extractJoinError({})).toBe('화상 채널 참여 실패');
    expect(extractJoinError({ error: {} })).toBe('화상 채널 참여 실패');
  });

  it('error.message 빈 문자열도 fallback (의미 없는 토스트 방지)', () => {
    expect(extractJoinError({ error: { message: '' } })).toBe('화상 채널 참여 실패');
  });

  it('error.message가 string이 아니면 fallback', () => {
    expect(extractJoinError({ error: { message: 123 } })).toBe('화상 채널 참여 실패');
  });

  it('null/undefined 입력 안전', () => {
    expect(extractJoinError(null)).toBe('화상 채널 참여 실패');
    expect(extractJoinError(undefined)).toBe('화상 채널 참여 실패');
  });

  it('커스텀 fallback', () => {
    expect(extractJoinError(null, '서버 응답 없음')).toBe('서버 응답 없음');
  });
});

describe('getTokenRefreshDelayMs', () => {
  it('기본 TTL 4h 사용 시 3.5h(=12_600_000ms) 후 갱신', () => {
    expect(getTokenRefreshDelayMs()).toBe(3.5 * 60 * 60 * 1000);
  });

  it('TTL이 30분 이하면 0 (즉시 갱신해 끊김 방지)', () => {
    expect(getTokenRefreshDelayMs(10 * 60 * 1000)).toBe(0);
    expect(getTokenRefreshDelayMs(30 * 60 * 1000)).toBe(0);
  });

  it('TTL = 30분 + 1ms이면 양수가 나온다 (boundary)', () => {
    expect(getTokenRefreshDelayMs(30 * 60 * 1000 + 1)).toBe(1);
  });

  it('TTL이 1h이면 30분 후 갱신', () => {
    expect(getTokenRefreshDelayMs(60 * 60 * 1000)).toBe(30 * 60 * 1000);
  });

  it('VOICE_TOKEN_TTL_MS는 4h(14_400_000ms)', () => {
    expect(VOICE_TOKEN_TTL_MS).toBe(14_400_000);
  });
});

describe('computePollingJitterMs', () => {
  it('주입한 random()이 0이면 0', () => {
    expect(computePollingJitterMs(5000, () => 0)).toBe(0);
  });

  it('주입한 random()이 0.5면 max의 절반(내림)', () => {
    expect(computePollingJitterMs(5000, () => 0.5)).toBe(2500);
  });

  it('주입한 random()이 1 직전이면 max-1 (정수 내림)', () => {
    expect(computePollingJitterMs(5000, () => 0.99999)).toBe(4999);
  });

  it('기본 호출도 [0, POLLING_JITTER_MAX_MS) 범위 안 (smoke)', () => {
    const v = computePollingJitterMs();
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(POLLING_JITTER_MAX_MS);
  });

  it('상수 값 검증: jitter max=5000ms, base interval=30000ms', () => {
    expect(POLLING_JITTER_MAX_MS).toBe(5000);
    expect(POLLING_BASE_INTERVAL_MS).toBe(30000);
  });
});
