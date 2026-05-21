import { describe, it, expect } from 'vitest';
import { parseKstDateToUtc, formatUtcToKstDateString, kstDayEndUtc } from '../kst-date';

describe('parseKstDateToUtc', () => {
  it('KST 자정 → UTC 전날 15:00', () => {
    const d = parseKstDateToUtc('2026-05-22');
    expect(d).not.toBeNull();
    expect(d!.toISOString()).toBe('2026-05-21T15:00:00.000Z');
  });

  it('연초 1월 1일 KST → UTC 12-31 15:00', () => {
    const d = parseKstDateToUtc('2026-01-01');
    expect(d!.toISOString()).toBe('2025-12-31T15:00:00.000Z');
  });

  it('윤년 2024-02-29 KST → 정상 변환', () => {
    const d = parseKstDateToUtc('2024-02-29');
    expect(d!.toISOString()).toBe('2024-02-28T15:00:00.000Z');
  });

  it('잘못된 형식 → null', () => {
    expect(parseKstDateToUtc('2026/05/22')).toBeNull();
    expect(parseKstDateToUtc('2026-5-22')).toBeNull();
    expect(parseKstDateToUtc('26-05-22')).toBeNull();
    expect(parseKstDateToUtc('not-a-date')).toBeNull();
    expect(parseKstDateToUtc('')).toBeNull();
  });
});

describe('kstDayEndUtc', () => {
  it('KST 23:59:59.999 = UTC 14:59:59.999 (당일)', () => {
    const d = kstDayEndUtc('2026-05-22');
    expect(d!.toISOString()).toBe('2026-05-22T14:59:59.999Z');
  });

  it('parseKstDateToUtc + 24h - 1ms 와 동일', () => {
    const start = parseKstDateToUtc('2026-05-22')!;
    const end = kstDayEndUtc('2026-05-22')!;
    expect(end.getTime() - start.getTime()).toBe(24 * 60 * 60 * 1000 - 1);
  });

  it('잘못된 형식 → null', () => {
    expect(kstDayEndUtc('bad')).toBeNull();
  });
});

describe('formatUtcToKstDateString', () => {
  it('UTC 자정 → KST 09:00 같은 날짜', () => {
    expect(formatUtcToKstDateString(new Date('2026-05-22T00:00:00.000Z'))).toBe('2026-05-22');
  });

  it('UTC 15:00 → KST 자정 다음 날', () => {
    expect(formatUtcToKstDateString(new Date('2026-05-21T15:00:00.000Z'))).toBe('2026-05-22');
  });

  it('UTC 14:59:59 → 같은 날 (KST 23:59:59)', () => {
    expect(formatUtcToKstDateString(new Date('2026-05-21T14:59:59.000Z'))).toBe('2026-05-21');
  });

  it('월말 경계 — UTC 5/31 15:00 → KST 6/1', () => {
    expect(formatUtcToKstDateString(new Date('2026-05-31T15:00:00.000Z'))).toBe('2026-06-01');
  });

  it('윤년 2024-02-29 round-trip', () => {
    const utc = parseKstDateToUtc('2024-02-29')!;
    expect(formatUtcToKstDateString(utc)).toBe('2024-02-29');
  });

  it('round-trip: parse → format = 원본', () => {
    const inputs = ['2026-01-01', '2026-05-22', '2026-12-31', '2024-02-29'];
    for (const s of inputs) {
      const utc = parseKstDateToUtc(s)!;
      expect(formatUtcToKstDateString(utc)).toBe(s);
    }
  });
});
