import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import { verifyLikelionToken, HandoffTokenError } from './handoff-token';

const SECRET = 'test-secret';
const NOW = 1_700_000_000; // seconds

function sign(payload: Record<string, unknown>) {
  return jwt.sign(payload, SECRET, { algorithm: 'HS256' });
}

const validClaims = {
  sub: '12345',
  email: 'user@likelion.net',
  name: '홍길동',
  classId: 'class-1',
  iat: NOW,
  exp: NOW + 60,
  jti: 'jti-1',
};

describe('verifyLikelionToken', () => {
  it('유효 토큰의 claim을 반환한다', () => {
    const claims = verifyLikelionToken(sign(validClaims), SECRET, NOW * 1000);
    expect(claims).toMatchObject({
      sub: '12345',
      email: 'user@likelion.net',
      name: '홍길동',
      classId: 'class-1',
      jti: 'jti-1',
    });
  });

  it('잘못된 서명은 HandoffTokenError를 던진다', () => {
    const bad = jwt.sign(validClaims, 'wrong-secret', { algorithm: 'HS256' });
    expect(() => verifyLikelionToken(bad, SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('만료된 토큰은 거부한다', () => {
    const expired = sign({ ...validClaims, iat: NOW - 120, exp: NOW - 60 });
    expect(() => verifyLikelionToken(expired, SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('필수 claim(email) 누락 시 거부한다', () => {
    const { email: _omit, ...noEmail } = validClaims;
    expect(() => verifyLikelionToken(sign(noEmail), SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('jti 누락 시 거부한다 (재사용 방지 불가)', () => {
    const { jti: _omit, ...noJti } = validClaims;
    expect(() => verifyLikelionToken(sign(noJti), SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('형식이 깨진 문자열은 거부한다', () => {
    expect(() => verifyLikelionToken('not-a-jwt', SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('exp 누락 시 거부한다 (jti TTL 후 무기한 재사용 방지)', () => {
    const { exp: _omit, ...noExp } = validClaims;
    expect(() => verifyLikelionToken(sign(noExp), SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('빈 문자열 email은 거부한다', () => {
    expect(() => verifyLikelionToken(sign({ ...validClaims, email: '' }), SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('숫자형 sub는 문자열로 변환해 허용한다', () => {
    const claims = verifyLikelionToken(sign({ ...validClaims, sub: 12345 }), SECRET, NOW * 1000);
    expect(claims.sub).toBe('12345');
  });
});
