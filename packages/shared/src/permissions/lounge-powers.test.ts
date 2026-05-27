import { describe, it, expect } from 'vitest';
import { canUseLoungePowerTools } from './lounge-powers';

describe('canUseLoungePowerTools — 라이브 룸 모더레이터(강사·보조·매니저)+ADMIN', () => {
  it.each([
    ['INSTRUCTOR', true], ['ASSISTANT', true], ['MANAGER', true], ['ADMIN', true],
    ['MENTOR', false], ['STUDENT', false], [null, false],
  ])('%s → %s', (role, expected) => {
    expect(canUseLoungePowerTools(role as string | null)).toBe(expected);
  });
});
