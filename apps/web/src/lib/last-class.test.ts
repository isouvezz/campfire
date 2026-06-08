import { describe, it, expect } from 'vitest';
import { extractClassIdFromPath, pickEntryClassId } from './last-class';

describe('extractClassIdFromPath', () => {
  it('/c/{id}/... 에서 classId 추출', () => {
    expect(extractClassIdFromPath('/c/abc/chat/x')).toBe('abc');
    expect(extractClassIdFromPath('/c/abc')).toBe('abc');
    expect(extractClassIdFromPath('/c/abc/')).toBe('abc');
  });
  it('bare /c·다른 경로는 null', () => {
    expect(extractClassIdFromPath('/c')).toBeNull();
    expect(extractClassIdFromPath('/login')).toBeNull();
    expect(extractClassIdFromPath('/channels/x')).toBeNull();
  });
});

describe('pickEntryClassId', () => {
  it('쿠키 클래스가 수강 목록에 있으면 그것', () => {
    expect(pickEntryClassId('b', ['a', 'b', 'c'])).toBe('b');
  });
  it('쿠키 없거나 목록에 없으면 첫 클래스로 폴백', () => {
    expect(pickEntryClassId(undefined, ['a', 'b'])).toBe('a');
    expect(pickEntryClassId(null, ['a', 'b'])).toBe('a');
    expect(pickEntryClassId('zzz', ['a', 'b'])).toBe('a'); // 탈퇴/삭제 클래스
  });
  it('수강 없으면 null', () => {
    expect(pickEntryClassId('a', [])).toBeNull();
    expect(pickEntryClassId(undefined, [])).toBeNull();
  });
});
