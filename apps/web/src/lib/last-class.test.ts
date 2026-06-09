import { describe, it, expect } from 'vitest';
import { extractClassIdFromPath, extractChannelIdFromPath, pickEntryClassId } from './last-class';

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

describe('extractChannelIdFromPath', () => {
  it('/c/{id}/chat/{channelId} 에서 channelId 추출', () => {
    expect(extractChannelIdFromPath('/c/abc/chat/ch1')).toBe('ch1');
    expect(extractChannelIdFromPath('/c/abc/chat/ch1/')).toBe('ch1');
  });
  it('채널 미지정 chat 루트·비-chat 경로는 null', () => {
    expect(extractChannelIdFromPath('/c/abc/chat')).toBeNull();
    expect(extractChannelIdFromPath('/c/abc')).toBeNull();
    expect(extractChannelIdFromPath('/c/abc/video')).toBeNull();
    expect(extractChannelIdFromPath('/login')).toBeNull();
  });
  // 추출값은 prisma findUnique(파라미터화)로만 흘러가고 리다이렉트엔 DB 검증된 ch.id만 쓰이므로
  // traversal 토큰이 캡쳐돼도 무해(실 채널 id는 uuid라 매칭 실패→폴백). 회귀 방지용 문서화.
  it('traversal 토큰은 캡쳐되더라도 다운스트림서 무해(findUnique 실패→폴백)', () => {
    expect(extractChannelIdFromPath('/c/abc/chat/..')).toBe('..');
    expect(extractChannelIdFromPath('/c/abc/chat/x/../../y')).toBe('x');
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
