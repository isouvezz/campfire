import { describe, it, expect } from 'vitest';
import { toKSTDate, isSameKSTDate } from './kst-date';

describe('toKSTDate — YYYY-MM-DD KST', () => {
  it('UTC 자정 직후는 KST 09:00 → 같은 날짜', () => {
    expect(toKSTDate(new Date('2026-05-11T00:00:00Z'))).toBe('2026-05-11');
  });
  it('UTC 15:00은 KST 자정 → 다음 날', () => {
    expect(toKSTDate(new Date('2026-05-10T15:00:00Z'))).toBe('2026-05-11');
  });
  it('UTC 14:59:59는 KST 23:59:59 → 같은 날', () => {
    expect(toKSTDate(new Date('2026-05-10T14:59:59Z'))).toBe('2026-05-10');
  });
});

describe('isSameKSTDate', () => {
  it('동일 KST 일자면 true', () => {
    const a = new Date('2026-05-10T15:30:00Z'); // KST 5/11 0:30
    const b = new Date('2026-05-11T13:00:00Z'); // KST 5/11 22:00
    expect(isSameKSTDate(a, b)).toBe(true);
  });
  it('KST 자정 경계 넘으면 false', () => {
    const a = new Date('2026-05-10T14:00:00Z'); // KST 5/10 23:00
    const b = new Date('2026-05-10T15:30:00Z'); // KST 5/11 0:30
    expect(isSameKSTDate(a, b)).toBe(false);
  });
});
