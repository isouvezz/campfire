import { describe, it, expect } from 'vitest';
import { validateJoinForm, hasJoinFormErrors, JOIN_MESSAGES } from '../join-validation';

const base = { name: '홍길동', email: 'hong@likelion.net', password: 'abcd1234', passwordConfirm: 'abcd1234' };

describe('validateJoinForm', () => {
  it('모든 값이 유효하면 에러 없음', () => {
    const errs = validateJoinForm(base);
    expect(hasJoinFormErrors(errs)).toBe(false);
  });

  it('이름이 비면 name 에러', () => {
    expect(validateJoinForm({ ...base, name: '   ' }).name).toBe(JOIN_MESSAGES.name);
  });

  it('이름이 30자 초과면 nameTooLong 에러', () => {
    expect(validateJoinForm({ ...base, name: 'a'.repeat(31) }).name).toBe(JOIN_MESSAGES.nameTooLong);
  });

  it('이메일 형식이 아니면 email 에러', () => {
    expect(validateJoinForm({ ...base, email: 'not-an-email' }).email).toBe(JOIN_MESSAGES.email);
    expect(validateJoinForm({ ...base, email: 'a@b' }).email).toBe(JOIN_MESSAGES.email);
  });

  it('비밀번호가 8자 미만이면 password 에러', () => {
    expect(validateJoinForm({ ...base, password: 'abc123', passwordConfirm: 'abc123' }).password).toBe(JOIN_MESSAGES.passwordShort);
  });

  it('비밀번호 확인이 다르면 passwordConfirm 에러', () => {
    expect(validateJoinForm({ ...base, passwordConfirm: 'different' }).passwordConfirm).toBe(JOIN_MESSAGES.passwordMismatch);
  });

  it('비밀번호 확인이 비어 있으면(아직 입력 전에도) 불일치로 간주', () => {
    expect(validateJoinForm({ ...base, passwordConfirm: '' }).passwordConfirm).toBe(JOIN_MESSAGES.passwordMismatch);
  });
});
