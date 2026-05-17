/**
 * parseRoomName 단위 테스트 — LiveKit room 명명 규칙 파싱.
 *
 * 규칙:
 *   - 화상 강의: `class-{classId}`
 *   - 라운지:    `class-{classId}-lounge`
 *
 * classId가 대시를 포함할 수 있으므로 `endsWith('-lounge')` 우선 분기가 핵심.
 * (cls-backend-5-lounge → classId='cls-backend-5' / kind='lounge')
 */

import { describe, it, expect } from 'vitest';
import { parseRoomName } from '../parse-room-name';

describe('parseRoomName', () => {
  it('단순 classId 화상 룸 → kind=video', () => {
    expect(parseRoomName('class-abc')).toEqual({ classId: 'abc', kind: 'video' });
  });

  it('대시 포함 classId 화상 룸 → kind=video (멀티-대시 보존)', () => {
    expect(parseRoomName('class-cls-backend-5')).toEqual({
      classId: 'cls-backend-5',
      kind: 'video',
    });
  });

  it('단순 classId 라운지 룸 → kind=lounge', () => {
    expect(parseRoomName('class-abc-lounge')).toEqual({ classId: 'abc', kind: 'lounge' });
  });

  it('대시 포함 classId 라운지 룸 → kind=lounge (endsWith 우선 분기)', () => {
    expect(parseRoomName('class-cls-backend-5-lounge')).toEqual({
      classId: 'cls-backend-5',
      kind: 'lounge',
    });
  });

  it('classId가 그 자체로 -lounge로 끝나는 변형도 분리 보존', () => {
    // 운영에서 발생할 가능성은 극히 낮으나, parser가 endsWith를 한 번만 strip하는지 확인.
    expect(parseRoomName('class-some-class-lounge')).toEqual({
      classId: 'some-class',
      kind: 'lounge',
    });
  });

  it('class- 접두만 있고 classId 비어 있음 → null', () => {
    expect(parseRoomName('class-')).toEqual({ classId: null, kind: null });
  });

  it('class- 접두 + -lounge만 있고 classId 비어 있음 → null', () => {
    expect(parseRoomName('class--lounge')).toEqual({ classId: null, kind: null });
  });

  it('class- 접두가 없으면 null (ingress, dm 등)', () => {
    expect(parseRoomName('random-name')).toEqual({ classId: null, kind: null });
    expect(parseRoomName('dm-xyz')).toEqual({ classId: null, kind: null });
    expect(parseRoomName('')).toEqual({ classId: null, kind: null });
  });
});
