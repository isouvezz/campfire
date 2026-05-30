import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isDesktop, pushBadge } from './desktop-bridge';

describe('desktop-bridge', () => {
  beforeEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });
  it('campfireDesktop 없으면 isDesktop=false', () => {
    (globalThis as { window?: unknown }).window = {};
    expect(isDesktop()).toBe(false);
  });
  it('campfireDesktop 있으면 isDesktop=true', () => {
    (globalThis as { window?: unknown }).window = { campfireDesktop: { isDesktop: true } };
    expect(isDesktop()).toBe(true);
  });
  it('pushBadge는 데스크톱에서만 setBadge 호출', () => {
    const setBadge = vi.fn();
    (globalThis as { window?: unknown }).window = { campfireDesktop: { isDesktop: true, setBadge } };
    pushBadge(3);
    expect(setBadge).toHaveBeenCalledWith(3);
  });
  it('웹(비데스크톱)에서 pushBadge는 무동작(throw 없음)', () => {
    (globalThis as { window?: unknown }).window = {};
    expect(() => pushBadge(3)).not.toThrow();
  });
});
