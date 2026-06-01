import { describe, it, expect } from 'vitest';
import { KOREAN_HOLIDAYS, KOREAN_HOLIDAYS_LIST, holidaysForYear } from './korean-holidays';

describe('KOREAN_HOLIDAYS', () => {
  it('신정·설날·추석·성탄절을 포함한다', () => {
    expect(KOREAN_HOLIDAYS.has('2026-01-01')).toBe(true);
    expect(KOREAN_HOLIDAYS.has('2026-02-17')).toBe(true); // 설날
    expect(KOREAN_HOLIDAYS.has('2026-09-25')).toBe(true); // 추석
    expect(KOREAN_HOLIDAYS.has('2026-12-25')).toBe(true);
  });
  it('대체공휴일을 포함한다', () => {
    expect(KOREAN_HOLIDAYS.has('2026-03-02')).toBe(true); // 삼일절 대체(3/1 일)
    expect(KOREAN_HOLIDAYS.has('2026-08-17')).toBe(true); // 광복절 대체(8/15 토)
  });
  it('평일은 포함하지 않는다', () => {
    expect(KOREAN_HOLIDAYS.has('2026-01-02')).toBe(false);
  });
  it('YYYY-MM-DD 형식만 담는다', () => {
    for (const d of KOREAN_HOLIDAYS) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('Set은 LIST에서 파생되어 크기가 같다', () => {
    expect(KOREAN_HOLIDAYS.size).toBe(KOREAN_HOLIDAYS_LIST.length);
  });
});

describe('KOREAN_HOLIDAYS_LIST / holidaysForYear', () => {
  it('각 항목은 날짜와 이름을 가진다', () => {
    for (const h of KOREAN_HOLIDAYS_LIST) {
      expect(h.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(h.name.length).toBeGreaterThan(0);
    }
  });
  it('이름 매핑이 정확하다(설날·추석)', () => {
    expect(KOREAN_HOLIDAYS_LIST.find((h) => h.date === '2026-02-17')?.name).toBe('설날');
    expect(KOREAN_HOLIDAYS_LIST.find((h) => h.date === '2026-09-25')?.name).toBe('추석');
  });
  it('holidaysForYear(2026)은 2026년만 반환한다', () => {
    const y = holidaysForYear(2026);
    expect(y.length).toBeGreaterThan(0);
    expect(y.every((h) => h.date.startsWith('2026-'))).toBe(true);
    expect(y.some((h) => h.date.startsWith('2027-'))).toBe(false);
  });
});
