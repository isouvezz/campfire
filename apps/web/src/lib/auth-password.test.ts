import { describe, it, expect } from 'vitest';
import { hashSync } from 'bcryptjs';
import { verifyPassword, hashPassword } from './auth-password';

describe('verifyPassword (M2 timing guard)', () => {
  it('올바른 비밀번호 → true', async () => {
    const hash = hashSync('correct-horse', 10);
    expect(await verifyPassword('correct-horse', hash)).toBe(true);
  });

  it('틀린 비밀번호 → false', async () => {
    const hash = hashSync('correct-horse', 10);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('hash가 null(사용자 부재) → false (더미 비교로 false, throw 없음)', async () => {
    expect(await verifyPassword('anything', null)).toBe(false);
  });

  it('hash가 undefined(SSO 전용 계정) → false', async () => {
    expect(await verifyPassword('anything', undefined)).toBe(false);
  });
});

describe('hashPassword', () => {
  it('해시 후 verifyPassword로 검증된다', async () => {
    const hash = await hashPassword('s3cret-pw');
    expect(hash).toMatch(/^\$2[aby]\$/);
    expect(await verifyPassword('s3cret-pw', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });
});
