import { describe, expect, it } from 'vitest';
import {
  EMPTY_INPUT_ERROR,
  ERROR_ALERT_CLASSNAME,
  ERROR_ALERT_PROPS,
  INPUT_CLASSNAME,
  INVALID_CREDENTIAL_ERROR,
  LABEL_CLASSNAME,
  LOGIN_API_ENDPOINT,
  LOGIN_ERROR_ID,
  LOGIN_REDIRECT_PATH,
  buildLoginRequestInit,
  getInputAriaProps,
  getSubmitAriaProps,
  parseLoginErrorMessage,
  validateLoginInput,
} from './_lib';

describe('validateLoginInput', () => {
  it('returns empty-input error when both fields blank', () => {
    expect(validateLoginInput('', '')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns empty-input error when email is whitespace', () => {
    expect(validateLoginInput('   ', 'password')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns empty-input error when password is whitespace', () => {
    expect(validateLoginInput('user@example.com', '\t\n')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns null when both fields have content', () => {
    expect(validateLoginInput('user@example.com', 'pw')).toBeNull();
  });
});

describe('parseLoginErrorMessage', () => {
  it('returns the server-provided message when present', () => {
    expect(parseLoginErrorMessage({ error: { message: '계정이 잠겼습니다' } })).toBe('계정이 잠겼습니다');
  });

  it('falls back to default credential error for null/undefined', () => {
    expect(parseLoginErrorMessage(null)).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseLoginErrorMessage(undefined)).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error key is missing', () => {
    expect(parseLoginErrorMessage({})).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error.message is missing or non-string', () => {
    expect(parseLoginErrorMessage({ error: {} })).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseLoginErrorMessage({ error: { message: 123 } })).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseLoginErrorMessage({ error: { message: '' } })).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error is a string (not an object)', () => {
    expect(parseLoginErrorMessage({ error: 'oops' })).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when input is a string or number', () => {
    expect(parseLoginErrorMessage('not json')).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseLoginErrorMessage(42)).toBe(INVALID_CREDENTIAL_ERROR);
  });
});

describe('endpoint constants', () => {
  it('LOGIN_API_ENDPOINT points at /api/login', () => {
    expect(LOGIN_API_ENDPOINT).toBe('/api/login');
  });

  it('LOGIN_REDIRECT_PATH points at root /', () => {
    expect(LOGIN_REDIRECT_PATH).toBe('/');
  });
});

describe('buildLoginRequestInit', () => {
  it('uses POST method', () => {
    const init = buildLoginRequestInit('a@b.com', 'pw');
    expect(init.method).toBe('POST');
  });

  it('sets Content-Type to application/json', () => {
    const init = buildLoginRequestInit('a@b.com', 'pw');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('serializes email/password into JSON body', () => {
    const init = buildLoginRequestInit('alice@example.com', 'hunter2');
    expect(typeof init.body).toBe('string');
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'alice@example.com',
      password: 'hunter2',
    });
  });

  it('preserves unicode in email/password without mangling', () => {
    const init = buildLoginRequestInit('재헌@likelion.org', '비밀번호🔥');
    expect(JSON.parse(init.body as string)).toEqual({
      email: '재헌@likelion.org',
      password: '비밀번호🔥',
    });
  });

  it('escapes embedded double-quotes safely (valid JSON)', () => {
    const init = buildLoginRequestInit('a"b@example.com', 'p"w');
    const body = init.body as string;
    expect(() => JSON.parse(body)).not.toThrow();
    expect(JSON.parse(body)).toEqual({ email: 'a"b@example.com', password: 'p"w' });
  });

  it('handles empty strings (caller should validate first, but builder is total)', () => {
    const init = buildLoginRequestInit('', '');
    expect(JSON.parse(init.body as string)).toEqual({ email: '', password: '' });
  });

  it('returns a fresh object each call (no shared mutable state)', () => {
    const a = buildLoginRequestInit('a@b.com', 'pw1');
    const b = buildLoginRequestInit('a@b.com', 'pw2');
    expect(a).not.toBe(b);
    expect(a.headers).not.toBe(b.headers);
  });

  it('does not include extra fields in body beyond email/password', () => {
    const init = buildLoginRequestInit('a@b.com', 'pw');
    const parsed = JSON.parse(init.body as string);
    expect(Object.keys(parsed).sort()).toEqual(['email', 'password']);
  });
});

describe('getInputAriaProps', () => {
  it('marks input invalid and links describedby when hasError=true', () => {
    expect(getInputAriaProps(true)).toEqual({
      'aria-invalid': true,
      'aria-describedby': LOGIN_ERROR_ID,
    });
  });

  it('clears invalid state and omits describedby when hasError=false', () => {
    const props = getInputAriaProps(false);
    expect(props['aria-invalid']).toBe(false);
    expect(props['aria-describedby']).toBeUndefined();
  });

  it('describedby target equals the alert region id (linkage invariant)', () => {
    expect(getInputAriaProps(true)['aria-describedby']).toBe(ERROR_ALERT_PROPS.id);
  });
});

describe('ERROR_ALERT_PROPS', () => {
  it('uses role=alert so screen readers announce the error immediately', () => {
    expect(ERROR_ALERT_PROPS.role).toBe('alert');
  });

  it('id matches LOGIN_ERROR_ID so input aria-describedby resolves', () => {
    expect(ERROR_ALERT_PROPS.id).toBe(LOGIN_ERROR_ID);
  });

  it('exports a stable shape (no extra keys) — protects against accidental drift', () => {
    expect(Object.keys(ERROR_ALERT_PROPS).sort()).toEqual(['id', 'role']);
  });
});

describe('getSubmitAriaProps', () => {
  it('signals busy + disabled to assistive tech during loading', () => {
    expect(getSubmitAriaProps(true)).toEqual({
      'aria-busy': true,
      'aria-disabled': true,
    });
  });

  it('returns idle state when not loading', () => {
    expect(getSubmitAriaProps(false)).toEqual({
      'aria-busy': false,
      'aria-disabled': false,
    });
  });

  it('returns a fresh object each call (no shared mutable state)', () => {
    const a = getSubmitAriaProps(true);
    const b = getSubmitAriaProps(true);
    expect(a).not.toBe(b);
  });
});

describe('INPUT_CLASSNAME / LABEL_CLASSNAME', () => {
  it('INPUT_CLASSNAME is a non-empty string (centralized input style)', () => {
    expect(typeof INPUT_CLASSNAME).toBe('string');
    expect(INPUT_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('INPUT_CLASSNAME contains the focus-ring tokens that drive keyboard a11y feedback', () => {
    // 키보드 사용자가 focus를 시각적으로 인지하려면 focus:ring/border 토큰이
    // 반드시 포함되어야 한다 — 회귀로 누락되면 a11y 손실이므로 이 invariant를 잠근다.
    expect(INPUT_CLASSNAME).toMatch(/focus:ring/);
    expect(INPUT_CLASSNAME).toMatch(/focus:border-orange/);
  });

  it('LABEL_CLASSNAME is a non-empty string (centralized label style)', () => {
    expect(typeof LABEL_CLASSNAME).toBe('string');
    expect(LABEL_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('LABEL_CLASSNAME marks the label as block + uppercase (visual contract)', () => {
    // page.tsx의 두 라벨이 동일 typography를 갖는다는 시각 계약을 invariant로 잠근다.
    expect(LABEL_CLASSNAME).toMatch(/\bblock\b/);
    expect(LABEL_CLASSNAME).toMatch(/\buppercase\b/);
  });
});

describe('ERROR_ALERT_CLASSNAME', () => {
  it('is a non-empty string (centralized error-alert style)', () => {
    expect(typeof ERROR_ALERT_CLASSNAME).toBe('string');
    expect(ERROR_ALERT_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('carries the danger color tokens (red bg + red foreground)', () => {
    // 위험 상태 시각 신호 — 회귀로 색상이 사라지면 사용자가 에러를 알아채기 어려워진다.
    expect(ERROR_ALERT_CLASSNAME).toMatch(/bg-red-/);
    expect(ERROR_ALERT_CLASSNAME).toMatch(/text-red-/);
  });

  it('uses flex layout so icon + message align horizontally', () => {
    // 아이콘과 메시지가 같은 baseline에 정렬되도록 flex+items-center가 invariant.
    expect(ERROR_ALERT_CLASSNAME).toMatch(/\bflex\b/);
    expect(ERROR_ALERT_CLASSNAME).toMatch(/items-center/);
  });

  it('is rounded with padding so it reads as a discrete alert region', () => {
    // 그저 빨간 텍스트가 아니라 알림 박스로 시각 분리 — rounded + padding 토큰이 그 계약.
    expect(ERROR_ALERT_CLASSNAME).toMatch(/rounded-/);
    expect(ERROR_ALERT_CLASSNAME).toMatch(/px-/);
    expect(ERROR_ALERT_CLASSNAME).toMatch(/py-/);
  });
});
