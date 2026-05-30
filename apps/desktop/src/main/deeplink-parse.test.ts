import { describe, it, expect } from 'vitest';
import { parseDeepLink } from './deeplink-parse';

describe('parseDeepLink', () => {
  it('SSO 핸드오프: 토큰을 web 경로로 변환', () => {
    expect(parseDeepLink('campfire://sso/likelion?t=abc.def.ghi')).toEqual({
      kind: 'sso',
      webPath: '/sso/likelion?t=abc.def.ghi',
    });
  });
  it('채널 입장 딥링크', () => {
    expect(parseDeepLink('campfire://c/cls-1/chat/ch-2')).toEqual({
      kind: 'navigate',
      webPath: '/c/cls-1/chat/ch-2',
    });
  });
  it('scheme 불일치/malformed → null', () => {
    expect(parseDeepLink('https://campfire.likelion.net/x')).toBeNull();
    expect(parseDeepLink('campfire://')).toEqual({ kind: 'navigate', webPath: '/' });
    expect(parseDeepLink('garbage')).toBeNull();
  });
  it('경로 순회/외부 호스트 주입 방어(상대경로만)', () => {
    expect(parseDeepLink('campfire://evil.com/x')?.webPath.startsWith('/')).toBe(true);
  });
});
