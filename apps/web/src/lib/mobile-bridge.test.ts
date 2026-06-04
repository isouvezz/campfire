import { describe, it, expect, beforeEach, vi } from 'vitest';
import { isNativeMobile, parsePushUrl, pushBackHandler, dispatchBack } from './mobile-bridge';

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

describe('백버튼 핸들러 스택', () => {
  it('등록된 핸들러 없으면 dispatchBack=false (앱 최소화로 폴백)', () => {
    expect(dispatchBack()).toBe(false);
  });

  it('최상위(최근 등록) 핸들러부터 호출, 첫 true 반환이 이벤트 소비', () => {
    const lower = vi.fn(() => true);
    const upper = vi.fn(() => true);
    const offLower = pushBackHandler(lower);
    const offUpper = pushBackHandler(upper);
    expect(dispatchBack()).toBe(true);
    expect(upper).toHaveBeenCalledTimes(1);
    expect(lower).not.toHaveBeenCalled(); // 위에서 소비됐으므로 아래는 호출 안 됨
    offUpper(); offLower();
  });

  it('false 반환 핸들러는 통과시키고 다음(아래) 핸들러로 내려감', () => {
    const lower = vi.fn(() => true);
    const upper = vi.fn(() => false); // 소비 안 함
    const offLower = pushBackHandler(lower);
    const offUpper = pushBackHandler(upper);
    expect(dispatchBack()).toBe(true);
    expect(upper).toHaveBeenCalledTimes(1);
    expect(lower).toHaveBeenCalledTimes(1);
    offUpper(); offLower();
  });

  it('해제 함수 호출 시 스택에서 제거', () => {
    const handler = vi.fn(() => true);
    const off = pushBackHandler(handler);
    off();
    expect(dispatchBack()).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it('핸들러가 throw해도 다음 핸들러로 진행', () => {
    const lower = vi.fn(() => true);
    const thrower = vi.fn(() => { throw new Error('boom'); });
    const offLower = pushBackHandler(lower);
    const offThrow = pushBackHandler(thrower);
    expect(dispatchBack()).toBe(true);
    expect(thrower).toHaveBeenCalledTimes(1);
    expect(lower).toHaveBeenCalledTimes(1);
    offThrow(); offLower();
  });
});
