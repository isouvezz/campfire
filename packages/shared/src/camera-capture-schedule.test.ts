import { describe, it, expect } from 'vitest';
import { isCaptureActiveNow, CaptureScheduleSchema, type CaptureScheduleRule } from './camera-capture-schedule';

// 기준 시각 헬퍼: KST 시각/요일을 UTC Date로. (KST = UTC+9)
// 예) 2026-05-28(목) 14:00 KST = 2026-05-28T05:00:00Z
const kst = (iso: string) => new Date(new Date(`${iso}+09:00`).toISOString());

const weekdayRule: CaptureScheduleRule[] = [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }];

describe('isCaptureActiveNow', () => {
  it('빈 스케줄이면 false', () => {
    expect(isCaptureActiveNow([], false, [], kst('2026-05-28T14:00:00'))).toBe(false);
    expect(isCaptureActiveNow(null, false, null, kst('2026-05-28T14:00:00'))).toBe(false);
  });
  it('창 안(목 14:00)이면 true', () => {
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-28T14:00:00'))).toBe(true);
  });
  it('창 밖(목 08:00)이면 false', () => {
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-28T08:00:00'))).toBe(false);
  });
  it('end는 배타적(18:00 정각이면 false)', () => {
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-28T18:00:00'))).toBe(false);
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-28T17:50:00'))).toBe(true);
  });
  it('요일 불일치(토요일)면 false', () => {
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-05-30T14:00:00'))).toBe(false);
  });
  it('점심 갭: 두 규칙으로 12:30 제외', () => {
    const lunch: CaptureScheduleRule[] = [
      { days: [4], start: '09:00', end: '12:00' },
      { days: [4], start: '13:00', end: '18:00' },
    ];
    expect(isCaptureActiveNow(lunch, false, [], kst('2026-05-28T12:30:00'))).toBe(false);
    expect(isCaptureActiveNow(lunch, false, [], kst('2026-05-28T11:30:00'))).toBe(true);
    expect(isCaptureActiveNow(lunch, false, [], kst('2026-05-28T14:00:00'))).toBe(true);
  });
  it('공휴일 제외 on이면 공휴일(설날)엔 false', () => {
    // 2026-02-17(화) = 설날
    expect(isCaptureActiveNow(weekdayRule, true, [], kst('2026-02-17T14:00:00'))).toBe(false);
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-02-17T14:00:00'))).toBe(true);
  });
  it('수동 제외일이면 false(제외 on일 때만)', () => {
    expect(isCaptureActiveNow(weekdayRule, true, ['2026-05-28'], kst('2026-05-28T14:00:00'))).toBe(false);
    expect(isCaptureActiveNow(weekdayRule, false, ['2026-05-28'], kst('2026-05-28T14:00:00'))).toBe(true);
  });
  it('KST 자정 경계: 14:55Z=23:55 목 true, 15:05Z=00:05 금 false(금 새벽)', () => {
    const lateThu: CaptureScheduleRule[] = [{ days: [4], start: '23:00', end: '23:59' }];
    expect(isCaptureActiveNow(lateThu, false, [], new Date('2026-05-28T14:55:00Z'))).toBe(true);
    expect(isCaptureActiveNow(lateThu, false, [], new Date('2026-05-28T15:05:00Z'))).toBe(false);
  });
  it('malformed 스케줄은 안전하게 false', () => {
    expect(isCaptureActiveNow('nope' as unknown as null, false, [], kst('2026-05-28T14:00:00'))).toBe(false);
  });
});

describe('CaptureScheduleSchema', () => {
  it('정상 규칙 통과', () => {
    expect(CaptureScheduleSchema.safeParse(weekdayRule).success).toBe(true);
  });
  it('잘못된 시각 거부', () => {
    expect(CaptureScheduleSchema.safeParse([{ days: [1], start: '25:00', end: '26:00' }]).success).toBe(false);
  });
  it('days 범위 밖 거부', () => {
    expect(CaptureScheduleSchema.safeParse([{ days: [7], start: '09:00', end: '18:00' }]).success).toBe(false);
  });
  it('start>=end 거부', () => {
    expect(CaptureScheduleSchema.safeParse([{ days: [1], start: '18:00', end: '09:00' }]).success).toBe(false);
  });
  it('빈 days 거부', () => {
    expect(CaptureScheduleSchema.safeParse([{ days: [], start: '09:00', end: '18:00' }]).success).toBe(false);
  });
});
