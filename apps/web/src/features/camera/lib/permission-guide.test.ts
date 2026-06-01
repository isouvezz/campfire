import { describe, it, expect } from 'vitest';
import { getPermissionUnblockGuide } from './permission-guide';

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0';
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:121.0) Gecko/20100101 Firefox/121.0';

describe('getPermissionUnblockGuide', () => {
  it('Chrome → chromium', () => {
    expect(getPermissionUnblockGuide(CHROME).browser).toBe('chromium');
  });
  it('Edge → chromium', () => {
    expect(getPermissionUnblockGuide(EDGE).browser).toBe('chromium');
  });
  it('Safari → safari', () => {
    expect(getPermissionUnblockGuide(SAFARI).browser).toBe('safari');
  });
  it('Firefox → firefox', () => {
    expect(getPermissionUnblockGuide(FIREFOX).browser).toBe('firefox');
  });
  it('알 수 없는 UA → other', () => {
    expect(getPermissionUnblockGuide('').browser).toBe('other');
  });
  it('모든 분기는 비어있지 않은 steps를 가진다', () => {
    for (const ua of [CHROME, EDGE, SAFARI, FIREFOX, '']) {
      expect(getPermissionUnblockGuide(ua).steps.length).toBeGreaterThan(0);
    }
  });
});
