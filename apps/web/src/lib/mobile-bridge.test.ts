import { describe, it, expect, beforeEach } from 'vitest';
import { isNativeMobile, parsePushUrl } from './mobile-bridge';

describe('mobile-bridge pure helpers', () => {
  beforeEach(() => { delete (globalThis as { Capacitor?: unknown }).Capacitor; });
  it('Capacitor 없으면 isNativeMobile=false', () => {
    expect(isNativeMobile()).toBe(false);
  });
  it('Capacitor.isNativePlatform()=true면 true', () => {
    (globalThis as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true };
    expect(isNativeMobile()).toBe(true);
  });
  it('parsePushUrl: data.url이 / 시작 경로면 반환, 아니면 null(외부 주입 방어)', () => {
    expect(parsePushUrl({ url: '/c/x/chat/y' })).toBe('/c/x/chat/y');
    expect(parsePushUrl({ url: 'https://evil.com' })).toBeNull();
    expect(parsePushUrl({})).toBeNull();
  });
});
