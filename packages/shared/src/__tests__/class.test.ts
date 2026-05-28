import { describe, it, expect } from 'vitest';
import { normalizeHomepageUrl } from '../schemas/class';

describe('normalizeHomepageUrl', () => {
  it('undefined/null → null (URL 제거)', () => {
    expect(normalizeHomepageUrl(undefined)).toEqual({ ok: true, value: null });
    expect(normalizeHomepageUrl(null)).toEqual({ ok: true, value: null });
  });

  it('빈 문자열/공백 → null', () => {
    expect(normalizeHomepageUrl('')).toEqual({ ok: true, value: null });
    expect(normalizeHomepageUrl('   ')).toEqual({ ok: true, value: null });
  });

  it('https URL 통과 (trim)', () => {
    expect(normalizeHomepageUrl('  https://likelion.net  ')).toEqual({
      ok: true,
      value: 'https://likelion.net',
    });
  });

  it('http URL 도 허용', () => {
    expect(normalizeHomepageUrl('http://example.com/path')).toEqual({
      ok: true,
      value: 'http://example.com/path',
    });
  });

  it('프로토콜 없는 값 거부', () => {
    expect(normalizeHomepageUrl('likelion.net')).toEqual({ ok: false });
  });

  it('비-http 프로토콜 거부', () => {
    expect(normalizeHomepageUrl('javascript:alert(1)')).toEqual({ ok: false });
    expect(normalizeHomepageUrl('ftp://files.example.com')).toEqual({ ok: false });
  });

  it('잘못된 형식 거부', () => {
    expect(normalizeHomepageUrl('http://')).toEqual({ ok: false });
    expect(normalizeHomepageUrl('not a url')).toEqual({ ok: false });
  });

  it('500자 초과 거부', () => {
    const longUrl = 'https://example.com/' + 'a'.repeat(500);
    expect(normalizeHomepageUrl(longUrl)).toEqual({ ok: false });
  });

  it('string 이 아닌 타입 거부', () => {
    expect(normalizeHomepageUrl(123)).toEqual({ ok: false });
    expect(normalizeHomepageUrl({})).toEqual({ ok: false });
  });
});
