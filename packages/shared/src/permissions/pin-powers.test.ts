import { describe, it, expect } from 'vitest';
import { canManagePins } from './pin-powers';

describe('canManagePins', () => {
  it('글로벌 ADMIN은 허용', () => {
    expect(canManagePins('STUDENT', 'ADMIN')).toBe(true);
  });
  it('MANAGER는 허용', () => {
    expect(canManagePins('MANAGER')).toBe(true);
  });
  it('INSTRUCTOR/ASSISTANT는 거부 (매니저 전용)', () => {
    expect(canManagePins('INSTRUCTOR')).toBe(false);
    expect(canManagePins('ASSISTANT')).toBe(false);
  });
  it('STUDENT는 거부', () => {
    expect(canManagePins('STUDENT')).toBe(false);
  });
  it('역할 없으면 거부', () => {
    expect(canManagePins(null)).toBe(false);
    expect(canManagePins(undefined)).toBe(false);
  });
});
