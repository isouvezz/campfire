import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  readLastActiveClassIdFromCookie,
  writeLastActiveClassIdToCookie,
  COOKIE_NAME,
  COOKIE_MAX_AGE_DAYS,
} from '../last-active-class';

describe('last-active-class', () => {
  it('빈 쿠키 → null', () => {
    expect(readLastActiveClassIdFromCookie('')).toBeNull();
  });

  it('다른 쿠키만 있으면 → null', () => {
    expect(readLastActiveClassIdFromCookie('foo=bar; baz=qux')).toBeNull();
  });

  it('쿠키 값 추출', () => {
    expect(readLastActiveClassIdFromCookie(`${COOKIE_NAME}=cls-frontend-7`)).toBe('cls-frontend-7');
  });

  it('다른 쿠키와 혼합', () => {
    expect(readLastActiveClassIdFromCookie(`foo=bar; ${COOKIE_NAME}=cls-x; baz=qux`)).toBe('cls-x');
  });

  it('URL-encoded 값 디코드', () => {
    expect(readLastActiveClassIdFromCookie(`${COOKIE_NAME}=cls%2Db-1`)).toBe('cls-b-1');
  });

  it('빈 값(lastActiveClassId=) → null', () => {
    expect(readLastActiveClassIdFromCookie(`${COOKIE_NAME}=`)).toBeNull();
  });

  it('잘못된 percent-encoding → null (malformed 값 전파 방지)', () => {
    expect(readLastActiveClassIdFromCookie(`${COOKIE_NAME}=%ZZ`)).toBeNull();
  });
});

describe('writeLastActiveClassIdToCookie', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('SSR 환경(document undefined)에서 throw 없이 종료', () => {
    vi.stubGlobal('document', undefined);
    expect(() => writeLastActiveClassIdToCookie('cls-1')).not.toThrow();
  });

  it('올바른 쿠키 포맷으로 document.cookie에 기록', () => {
    const written: string[] = [];
    vi.stubGlobal('document', {
      set cookie(v: string) {
        written.push(v);
      },
    });

    writeLastActiveClassIdToCookie('cls-2');

    const expectedMaxAge = COOKIE_MAX_AGE_DAYS * 24 * 60 * 60;
    expect(written).toHaveLength(1);
    expect(written[0]).toContain(`${COOKIE_NAME}=cls-2`);
    expect(written[0]).toContain('Path=/');
    expect(written[0]).toContain(`Max-Age=${expectedMaxAge}`);
    expect(written[0]).toContain('SameSite=Lax');
  });
});
