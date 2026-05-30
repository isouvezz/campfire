import { describe, it, expect } from 'vitest';
import { isInAppUrl } from './url-allow';

const ALLOWED = ['https://campfire.likelion.net'];

describe('isInAppUrl', () => {
  it('같은 origin은 in-app', () => {
    expect(isInAppUrl('https://campfire.likelion.net/c/x/chat/y', ALLOWED)).toBe(true);
  });
  it('다른 origin(외부 링크)은 false', () => {
    expect(isInAppUrl('https://evil.com', ALLOWED)).toBe(false);
    expect(isInAppUrl('https://google.com/search', ALLOWED)).toBe(false);
  });
  it('http 다운그레이드/서브도메인 위장 거부', () => {
    expect(isInAppUrl('http://campfire.likelion.net', ALLOWED)).toBe(false);
    expect(isInAppUrl('https://campfire.likelion.net.evil.com', ALLOWED)).toBe(false);
  });
  it('malformed/비-http는 false', () => {
    expect(isInAppUrl('javascript:alert(1)', ALLOWED)).toBe(false);
    expect(isInAppUrl('not a url', ALLOWED)).toBe(false);
  });
});
