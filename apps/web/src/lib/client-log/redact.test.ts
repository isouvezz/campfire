// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { redact, stripQuery } from './redact';

describe('redact', () => {
  it('이메일·전화번호를 마스킹', () => {
    expect(redact('contact me@x.com or 010-1234-5678')).toBe(
      'contact [REDACTED_EMAIL] or [REDACTED_PHONE]',
    );
  });
  it('중첩 객체/배열을 재귀 마스킹', () => {
    const out = redact({ a: ['x@y.com'], b: { c: 'call 010 1234 5678' } }) as Record<string, unknown>;
    expect(out).toEqual({ a: ['[REDACTED_EMAIL]'], b: { c: 'call [REDACTED_PHONE]' } });
  });
  it('비문자열은 그대로', () => {
    expect(redact(42)).toBe(42);
    expect(redact(true)).toBe(true);
  });
});

describe('stripQuery', () => {
  it('쿼리·해시 제거', () => {
    expect(stripQuery('/chat/abc?token=secret#frag')).toBe('/chat/abc');
    expect(stripQuery('/plain')).toBe('/plain');
  });
});
