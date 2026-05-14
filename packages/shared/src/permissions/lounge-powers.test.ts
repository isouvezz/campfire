import { describe, it, expect } from 'vitest';
import { canUseLoungePowerTools } from './lounge-powers';

describe('canUseLoungePowerTools', () => {
  it('관리 권한자 true', () => {
    expect(canUseLoungePowerTools('INSTRUCTOR')).toBe(true);
    expect(canUseLoungePowerTools('ASSISTANT')).toBe(true);
    expect(canUseLoungePowerTools('MANAGER')).toBe(true);
    expect(canUseLoungePowerTools('ADMIN')).toBe(true);
  });

  it('STUDENT false', () => {
    expect(canUseLoungePowerTools('STUDENT')).toBe(false);
  });

  it('MENTOR false (라운지는 management 권한 기준)', () => {
    expect(canUseLoungePowerTools('MENTOR')).toBe(false);
  });

  it('null/undefined false', () => {
    expect(canUseLoungePowerTools(null)).toBe(false);
    expect(canUseLoungePowerTools(undefined)).toBe(false);
  });
});
