import { describe, it, expect } from 'vitest';
import { formatCallDuration } from './format-call-duration';

describe('formatCallDuration', () => {
  it('1시간 미만은 m:ss', () => {
    expect(formatCallDuration(0)).toBe('0:00');
    expect(formatCallDuration(5)).toBe('0:05');
    expect(formatCallDuration(75)).toBe('1:15');
    expect(formatCallDuration(600)).toBe('10:00');
  });
  it('1시간 이상은 h:mm:ss', () => {
    expect(formatCallDuration(3600)).toBe('1:00:00');
    expect(formatCallDuration(3661)).toBe('1:01:01');
  });
  it('음수/비정상은 0:00', () => {
    expect(formatCallDuration(-5)).toBe('0:00');
    expect(formatCallDuration(Number.NaN)).toBe('0:00');
  });
});
