import { describe, expect, it } from 'vitest';
import {
  ADMIN_ONLY_ERROR,
  EMPTY_INPUT_ERROR,
  INVALID_CREDENTIAL_ERROR,
  parseAdminLoginErrorMessage,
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
    expect(validateLoginInput('admin@example.com', '\t\n')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns null when both fields have content', () => {
    expect(validateLoginInput('admin@example.com', 'pw')).toBeNull();
  });
});

describe('parseAdminLoginErrorMessage', () => {
  it('returns admin-only message when server signals "Admin access only"', () => {
    expect(parseAdminLoginErrorMessage({ error: 'Admin access only' })).toBe(ADMIN_ONLY_ERROR);
  });

  it('falls back to credential error for unrelated server error string', () => {
    expect(parseAdminLoginErrorMessage({ error: 'Invalid credentials' })).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back to credential error for null/undefined', () => {
    expect(parseAdminLoginErrorMessage(null)).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseAdminLoginErrorMessage(undefined)).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error key is missing', () => {
    expect(parseAdminLoginErrorMessage({})).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error is an object (not the admin-only string)', () => {
    expect(parseAdminLoginErrorMessage({ error: { message: 'Admin access only' } })).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when input is a string or number', () => {
    expect(parseAdminLoginErrorMessage('Admin access only')).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseAdminLoginErrorMessage(42)).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('exact-match: similar but distinct strings do not promote to admin-only', () => {
    expect(parseAdminLoginErrorMessage({ error: 'admin access only' })).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseAdminLoginErrorMessage({ error: 'Admin access only ' })).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseAdminLoginErrorMessage({ error: 'Admin access only!' })).toBe(INVALID_CREDENTIAL_ERROR);
  });
});
