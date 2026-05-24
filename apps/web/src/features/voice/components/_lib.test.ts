import { describe, it, expect } from 'vitest';
import {
  VOICE_SCREEN_SHARE_SOURCE,
  filterVoiceGridTracks,
  pickFocusedScreenShare,
  buildParticipantStatesKey,
  mapVoiceParticipantStates,
  getDeviceFallbackLabel,
  filterEnumeratedDevices,
  type FilterableTrack,
} from './_lib';

describe('pickFocusedScreenShare', () => {
  it('공유가 없으면 null', () => {
    expect(pickFocusedScreenShare([], null)).toBeNull();
    expect(pickFocusedScreenShare([], 'a')).toBeNull();
  });

  it('포커스 미설정이면 가장 최근(마지막) 공유 선택', () => {
    expect(pickFocusedScreenShare(['a', 'b', 'c'], null)).toBe('c');
  });

  it('현재 포커스가 목록에 있으면 유지', () => {
    expect(pickFocusedScreenShare(['a', 'b', 'c'], 'a')).toBe('a');
  });

  it('현재 포커스가 사라졌으면 마지막 공유로 폴백', () => {
    expect(pickFocusedScreenShare(['b', 'c'], 'a')).toBe('c');
  });

  it('단일 공유면 그 항목', () => {
    expect(pickFocusedScreenShare(['only'], null)).toBe('only');
  });
});

describe('filterVoiceGridTracks', () => {
  const cam = { source: 'camera', publication: { isSubscribed: true } } satisfies FilterableTrack;
  const camNoPub = { source: 'camera' } satisfies FilterableTrack;
  const screenSubscribed = {
    source: 'screen_share',
    publication: { isSubscribed: true },
  } satisfies FilterableTrack;
  const screenUnsubscribed = {
    source: 'screen_share',
    publication: { isSubscribed: false },
  } satisfies FilterableTrack;
  const screenUndefinedFlag = {
    source: 'screen_share',
    publication: {},
  } satisfies FilterableTrack;
  const screenNoPub = { source: 'screen_share' } satisfies FilterableTrack;

  it('카메라 등 비-ScreenShare 트랙은 publication 유무와 무관하게 항상 통과', () => {
    expect(filterVoiceGridTracks([cam, camNoPub])).toEqual([cam, camNoPub]);
  });

  it('ScreenShare는 isSubscribed=true일 때만 포함', () => {
    expect(filterVoiceGridTracks([screenSubscribed])).toEqual([screenSubscribed]);
  });

  it('ScreenShare isSubscribed=false → 그리드에서 제외 (race 중 빈 검은 타일 차단)', () => {
    expect(filterVoiceGridTracks([screenUnsubscribed])).toEqual([]);
  });

  it('ScreenShare isSubscribed=undefined → 제외 (race 중간 상태)', () => {
    expect(filterVoiceGridTracks([screenUndefinedFlag])).toEqual([]);
  });

  it('ScreenShare publication 자체 없음 → 제외 (잘못된 트랙 reference)', () => {
    expect(filterVoiceGridTracks([screenNoPub])).toEqual([]);
  });

  it('카메라 + 구독된 ScreenShare 혼합 — 둘 다 통과', () => {
    expect(filterVoiceGridTracks([cam, screenSubscribed])).toEqual([cam, screenSubscribed]);
  });

  it('빈 배열 → 빈 배열', () => {
    expect(filterVoiceGridTracks([])).toEqual([]);
  });

  it('VOICE_SCREEN_SHARE_SOURCE 상수가 livekit-client Track.Source.ScreenShare 값과 일치', () => {
    expect(VOICE_SCREEN_SHARE_SOURCE).toBe('screen_share');
  });

  it('커스텀 screenShareSource 인자를 받으면 그 값을 기준으로 필터', () => {
    const customScreen = { source: 'custom_screen', publication: { isSubscribed: false } };
    const customScreenOk = { source: 'custom_screen', publication: { isSubscribed: true } };
    expect(filterVoiceGridTracks([customScreen, customScreenOk], 'custom_screen')).toEqual([
      customScreenOk,
    ]);
  });
});

describe('buildParticipantStatesKey', () => {
  it('단일 참가자 — `identity:mic:speaking` 형식', () => {
    expect(
      buildParticipantStatesKey([
        { identity: 'alice', isMicrophoneEnabled: true, isSpeaking: false },
      ]),
    ).toBe('alice:true:false');
  });

  it('여러 참가자 — `|` 구분', () => {
    expect(
      buildParticipantStatesKey([
        { identity: 'alice', isMicrophoneEnabled: true, isSpeaking: false },
        { identity: 'bob', isMicrophoneEnabled: false, isSpeaking: true },
      ]),
    ).toBe('alice:true:false|bob:false:true');
  });

  it('빈 배열 → 빈 문자열 (useEffect deps로 안전한 stable value)', () => {
    expect(buildParticipantStatesKey([])).toBe('');
  });

  it('동일 입력 두 번 호출 시 동일 key (useEffect 재실행 차단)', () => {
    const states = [
      { identity: 'alice', isMicrophoneEnabled: true, isSpeaking: false },
    ];
    expect(buildParticipantStatesKey(states)).toBe(buildParticipantStatesKey(states));
  });

  it('isSpeaking 한 비트만 바뀌면 key가 달라짐 (인디케이터 갱신 trigger)', () => {
    const before = [{ identity: 'alice', isMicrophoneEnabled: true, isSpeaking: false }];
    const after = [{ identity: 'alice', isMicrophoneEnabled: true, isSpeaking: true }];
    expect(buildParticipantStatesKey(before)).not.toBe(buildParticipantStatesKey(after));
  });
});

describe('mapVoiceParticipantStates', () => {
  it('identity·mic·speaking만 픽 — 다른 필드는 무시', () => {
    const input = [
      {
        identity: 'alice',
        isMicrophoneEnabled: true,
        isSpeaking: false,
      },
    ];
    expect(mapVoiceParticipantStates(input)).toEqual([
      { identity: 'alice', isMicrophoneEnabled: true, isSpeaking: false },
    ]);
  });

  it('빈 배열 → 빈 배열', () => {
    expect(mapVoiceParticipantStates([])).toEqual([]);
  });

  it('순서 유지 (참가자 grid 순서 그대로 dispatch)', () => {
    const input = [
      { identity: 'a', isMicrophoneEnabled: true, isSpeaking: false },
      { identity: 'b', isMicrophoneEnabled: false, isSpeaking: true },
      { identity: 'c', isMicrophoneEnabled: true, isSpeaking: true },
    ];
    expect(mapVoiceParticipantStates(input).map((p) => p.identity)).toEqual(['a', 'b', 'c']);
  });
});

describe('getDeviceFallbackLabel', () => {
  it('audioinput → "마이크 ${deviceId 8자}"', () => {
    expect(getDeviceFallbackLabel('audioinput', '12345678abcdef')).toBe('마이크 12345678');
  });

  it('videoinput → "카메라 ${deviceId 8자}"', () => {
    expect(getDeviceFallbackLabel('videoinput', '12345678abcdef')).toBe('카메라 12345678');
  });

  it('audiooutput 등 그 외 kind → "카메라" prefix (audioinput만 마이크 분기)', () => {
    expect(getDeviceFallbackLabel('audiooutput', 'abcd1234ef')).toBe('카메라 abcd1234');
  });

  it('deviceId가 8자 미만이면 그대로 사용 (substring 시맨틱)', () => {
    expect(getDeviceFallbackLabel('audioinput', 'abc')).toBe('마이크 abc');
  });

  it('deviceId 정확히 8자 — 자르지 않고 그대로 표시', () => {
    expect(getDeviceFallbackLabel('audioinput', '12345678')).toBe('마이크 12345678');
  });

  it('빈 deviceId → "마이크 " (보호적 fallback)', () => {
    expect(getDeviceFallbackLabel('audioinput', '')).toBe('마이크 ');
  });
});

describe('filterEnumeratedDevices', () => {
  const mic = { kind: 'audioinput', deviceId: 'mic1', label: 'Mic 1' } as MediaDeviceInfo;
  const cam = { kind: 'videoinput', deviceId: 'cam1', label: 'Cam 1' } as MediaDeviceInfo;
  const speaker = { kind: 'audiooutput', deviceId: 'spk1', label: 'Speaker 1' } as MediaDeviceInfo;
  const placeholder = { kind: 'audioinput', deviceId: '', label: '' } as MediaDeviceInfo;

  it('audioinput 요청 → 마이크 항목만', () => {
    expect(filterEnumeratedDevices([mic, cam, speaker], 'audioinput')).toEqual([mic]);
  });

  it('videoinput 요청 → 카메라 항목만', () => {
    expect(filterEnumeratedDevices([mic, cam, speaker], 'videoinput')).toEqual([cam]);
  });

  it('deviceId가 빈 문자열인 placeholder는 제외 (선택 시 빈 id로 트랙 끊김 방지)', () => {
    expect(filterEnumeratedDevices([mic, placeholder], 'audioinput')).toEqual([mic]);
  });

  it('빈 배열 → 빈 배열', () => {
    expect(filterEnumeratedDevices([], 'audioinput')).toEqual([]);
  });

  it('kind 일치 항목 0개 → 빈 배열', () => {
    expect(filterEnumeratedDevices([cam, speaker], 'audioinput')).toEqual([]);
  });
});
