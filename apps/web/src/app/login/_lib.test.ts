import { describe, expect, it } from 'vitest';
import {
  EMPTY_INPUT_ERROR,
  INVALID_CREDENTIAL_ERROR,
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
