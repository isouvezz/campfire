import { describe, expect, it } from 'vitest';
import {
  addHelpRequest,
  extractConnectionError,
  extractTokenError,
  findMyBreakoutRoomId,
  matchesClassId,
  removeHelpRequest,
} from './_lib';

describe('extractTokenError', () => {
  it('정상 응답의 error.message를 반환한다', () => {
    expect(extractTokenError({ error: { message: '권한 없음' } })).toBe('권한 없음');
  });

  it('error.message가 없으면 fallback', () => {
    expect(extractTokenError({ error: {} })).toBe('Failed to get token');
    expect(extractTokenError({})).toBe('Failed to get token');
  });

  it('error.message가 빈 문자열이면 fallback (의미 없는 메시지 노출 방지)', () => {
    expect(extractTokenError({ error: { message: '' } })).toBe('Failed to get token');
  });

  it('error.message가 string이 아니면 fallback (예: 객체/숫자)', () => {
    expect(extractTokenError({ error: { message: 123 } })).toBe('Failed to get token');
    expect(extractTokenError({ error: { message: { code: 'X' } } })).toBe('Failed to get token');
  });

  it('null/undefined/non-object 입력도 안전하게 fallback', () => {
    expect(extractTokenError(null)).toBe('Failed to get token');
    expect(extractTokenError(undefined)).toBe('Failed to get token');
    expect(extractTokenError('error string')).toBe('Failed to get token');
  });

  it('커스텀 fallback 메시지를 받아 사용한다', () => {
    expect(extractTokenError({}, '브레이크아웃 토큰 발급 실패')).toBe('브레이크아웃 토큰 발급 실패');
  });
});

describe('extractConnectionError', () => {
  it('Error 인스턴스의 message를 반환한다', () => {
    expect(extractConnectionError(new Error('네트워크 끊김'))).toBe('네트워크 끊김');
  });

  it('Error의 message가 비어있으면 fallback (구별되지 않는 빈 토스트 방지)', () => {
    expect(extractConnectionError(new Error(''))).toBe('Connection failed');
  });

  it('Error 아닌 throw value는 fallback (string/number/null 모두)', () => {
    expect(extractConnectionError('raw string')).toBe('Connection failed');
    expect(extractConnectionError(42)).toBe('Connection failed');
    expect(extractConnectionError(null)).toBe('Connection failed');
    expect(extractConnectionError(undefined)).toBe('Connection failed');
  });

  it('커스텀 fallback 사용', () => {
    expect(extractConnectionError(null, '음성 연결 실패')).toBe('음성 연결 실패');
  });
});

describe('matchesClassId', () => {
  it('payload.classId === expected이면 true', () => {
    expect(matchesClassId({ classId: 'c1' }, 'c1')).toBe(true);
  });

  it('classId 불일치는 false (다른 클래스 이벤트 격리)', () => {
    expect(matchesClassId({ classId: 'c1' }, 'c2')).toBe(false);
  });

  it('expected가 null이면 false (아직 클래스 미선택 상태에서 이벤트 무시)', () => {
    expect(matchesClassId({ classId: 'c1' }, null)).toBe(false);
  });
});

describe('findMyBreakoutRoomId', () => {
  it('participants에 currentUserId가 있는 첫 룸의 id를 반환', () => {
    const rooms = [
      { id: 'r1', participants: ['alice', 'bob'] },
      { id: 'r2', participants: ['carol'] },
    ];
    expect(findMyBreakoutRoomId(rooms, 'carol')).toBe('r2');
  });

  it('어느 룸에도 없으면 null (학생이 아직 자율 선택 전)', () => {
    const rooms = [{ id: 'r1', participants: ['alice'] }];
    expect(findMyBreakoutRoomId(rooms, 'bob')).toBeNull();
  });

  it('빈 rooms면 null', () => {
    expect(findMyBreakoutRoomId([], 'alice')).toBeNull();
  });

  it('participants 빈 룸은 매치되지 않는다', () => {
    expect(findMyBreakoutRoomId([{ id: 'r1', participants: [] }], 'alice')).toBeNull();
  });
});

describe('addHelpRequest', () => {
  it('새 userId를 큐 끝에 추가', () => {
    expect(addHelpRequest(['alice'], 'bob')).toEqual(['alice', 'bob']);
  });

  it('이미 큐에 있는 userId는 dedup 후 끝으로 이동 (최신 요청 강조)', () => {
    expect(addHelpRequest(['alice', 'bob', 'carol'], 'alice')).toEqual(['bob', 'carol', 'alice']);
  });

  it('빈 큐에 추가', () => {
    expect(addHelpRequest([], 'alice')).toEqual(['alice']);
  });

  it('새 배열을 반환 (입력 mutate 방지)', () => {
    const input = ['alice'];
    const result = addHelpRequest(input, 'bob');
    expect(result).not.toBe(input);
    expect(input).toEqual(['alice']);
  });
});

describe('removeHelpRequest', () => {
  it('userId 제거', () => {
    expect(removeHelpRequest(['alice', 'bob'], 'alice')).toEqual(['bob']);
  });

  it('없는 userId 제거 시 동등한 배열', () => {
    expect(removeHelpRequest(['alice'], 'bob')).toEqual(['alice']);
  });

  it('동일 userId가 중복으로 들어있어도 모두 제거 (안전망)', () => {
    expect(removeHelpRequest(['alice', 'bob', 'alice'], 'alice')).toEqual(['bob']);
  });

  it('빈 큐도 안전', () => {
    expect(removeHelpRequest([], 'alice')).toEqual([]);
  });
});

