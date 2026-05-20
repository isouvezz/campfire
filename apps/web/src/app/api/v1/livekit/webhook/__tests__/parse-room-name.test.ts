/**
 * parseRoomName 단위 테스트 — LiveKit room 명명 규칙 파싱.
 *
 * 규칙:
 *   - 화상 강의: `class-{classId}`
 *   - 라운지:    `class-{classId}-lounge`
 *   - 음성 채널: `voice-{channelId}`
 *
 * classId가 대시를 포함할 수 있으므로 `endsWith('-lounge')` 우선 분기가 핵심.
 * (cls-backend-5-lounge → classId='cls-backend-5' / kind='lounge')
 */

import { describe, it, expect } from 'vitest';
import { parseRoomName } from '../parse-room-name';

describe('parseRoomName', () => {
  it('단순 classId 화상 룸 → kind=video', () => {
    expect(parseRoomName('class-abc')).toEqual({ classId: 'abc', channelId: null, kind: 'video' });
  });

  it('대시 포함 classId 화상 룸 → kind=video (멀티-대시 보존)', () => {
    expect(parseRoomName('class-cls-backend-5')).toEqual({
      classId: 'cls-backend-5',
      channelId: null,
      kind: 'video',
    });
  });

  it('단순 classId 라운지 룸 → kind=lounge', () => {
    expect(parseRoomName('class-abc-lounge')).toEqual({
      classId: 'abc',
      channelId: null,
      kind: 'lounge',
    });
  });

  it('대시 포함 classId 라운지 룸 → kind=lounge (endsWith 우선 분기)', () => {
    expect(parseRoomName('class-cls-backend-5-lounge')).toEqual({
      classId: 'cls-backend-5',
      channelId: null,
      kind: 'lounge',
    });
  });

  it('classId가 그 자체로 -lounge로 끝나는 변형도 분리 보존', () => {
    expect(parseRoomName('class-some-class-lounge')).toEqual({
      classId: 'some-class',
      channelId: null,
      kind: 'lounge',
    });
  });

  it('음성 채널 룸 → kind=voice + channelId 추출', () => {
    expect(parseRoomName('voice-ch-bk5-voice-study')).toEqual({
      classId: null,
      channelId: 'ch-bk5-voice-study',
      kind: 'voice',
    });
  });

  it('단순 channelId 음성 채널 룸 → kind=voice', () => {
    expect(parseRoomName('voice-abc')).toEqual({
      classId: null,
      channelId: 'abc',
      kind: 'voice',
    });
  });

  it('voice- 접두만 있고 channelId 비어 있음 → null', () => {
    expect(parseRoomName('voice-')).toEqual({ classId: null, channelId: null, kind: null });
  });

  it('class- 접두만 있고 classId 비어 있음 → null', () => {
    expect(parseRoomName('class-')).toEqual({ classId: null, channelId: null, kind: null });
  });

  it('class- 접두 + -lounge만 있고 classId 비어 있음 → null', () => {
    expect(parseRoomName('class--lounge')).toEqual({ classId: null, channelId: null, kind: null });
  });

  it('class-/voice- 접두가 없으면 null (ingress, dm 등)', () => {
    expect(parseRoomName('random-name')).toEqual({ classId: null, channelId: null, kind: null });
    expect(parseRoomName('dm-xyz')).toEqual({ classId: null, channelId: null, kind: null });
    expect(parseRoomName('')).toEqual({ classId: null, channelId: null, kind: null });
  });
});
