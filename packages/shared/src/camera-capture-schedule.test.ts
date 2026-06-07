import { describe, it, expect } from 'vitest';
import {
  isCaptureActiveNow,
  jobIdToUtcDate,
  CaptureScheduleSchema,
  ManualExclusionsSchema,
  normalizeExclusion,
  type CaptureScheduleRule,
} from './camera-capture-schedule';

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
  it('종일 수동 제외일은 공휴일 제외 체크와 무관하게 항상 적용', () => {
    // 레거시 문자열(종일)
    expect(isCaptureActiveNow(weekdayRule, false, ['2026-05-28'], kst('2026-05-28T14:00:00'))).toBe(false);
    expect(isCaptureActiveNow(weekdayRule, true, ['2026-05-28'], kst('2026-05-28T14:00:00'))).toBe(false);
    // 객체(종일)
    expect(isCaptureActiveNow(weekdayRule, false, [{ date: '2026-05-28' }], kst('2026-05-28T14:00:00'))).toBe(false);
    // 다른 날은 영향 없음
    expect(isCaptureActiveNow(weekdayRule, false, [{ date: '2026-05-27' }], kst('2026-05-28T14:00:00'))).toBe(true);
  });
  it('시간범위 수동 제외: 해당 날짜의 [start,end) 구간만 제외', () => {
    const ex = [{ date: '2026-05-28', start: '12:00', end: '13:00' }];
    expect(isCaptureActiveNow(weekdayRule, false, ex, kst('2026-05-28T12:30:00'))).toBe(false); // 구간 내
    expect(isCaptureActiveNow(weekdayRule, false, ex, kst('2026-05-28T11:30:00'))).toBe(true);  // 구간 전
    expect(isCaptureActiveNow(weekdayRule, false, ex, kst('2026-05-28T13:00:00'))).toBe(true);  // end 배타
    // 다른 날(05-27 수 12:30)은 이 시간범위 제외와 무관 → 스케줄대로 캡쳐
    expect(isCaptureActiveNow(weekdayRule, false, ex, kst('2026-05-27T12:30:00'))).toBe(true);
  });
  it('공휴일 자동 제외는 여전히 excludeHolidays 체크에만 의존', () => {
    // 2026-02-17(화) = 설날
    expect(isCaptureActiveNow(weekdayRule, true, [], kst('2026-02-17T14:00:00'))).toBe(false);
    expect(isCaptureActiveNow(weekdayRule, false, [], kst('2026-02-17T14:00:00'))).toBe(true);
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

describe('ManualExclusionsSchema', () => {
  it('레거시 문자열 → 종일 객체로 정규화', () => {
    const r = ManualExclusionsSchema.safeParse(['2026-05-28']);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data[0]).toEqual({ date: '2026-05-28' });
  });
  it('종일 객체 통과', () => {
    expect(ManualExclusionsSchema.safeParse([{ date: '2026-05-28' }]).success).toBe(true);
  });
  it('시간범위 객체 통과', () => {
    expect(ManualExclusionsSchema.safeParse([{ date: '2026-05-28', start: '12:00', end: '13:00' }]).success).toBe(true);
  });
  it('start만 있고 end 없으면 거부', () => {
    expect(ManualExclusionsSchema.safeParse([{ date: '2026-05-28', start: '12:00' }]).success).toBe(false);
  });
  it('start>=end 거부', () => {
    expect(ManualExclusionsSchema.safeParse([{ date: '2026-05-28', start: '13:00', end: '12:00' }]).success).toBe(false);
  });
  it('잘못된 날짜 형식 거부', () => {
    expect(ManualExclusionsSchema.safeParse(['2026/05/28']).success).toBe(false);
  });
});

describe('normalizeExclusion', () => {
  it('문자열 → 종일', () => {
    expect(normalizeExclusion('2026-05-28')).toEqual({ date: '2026-05-28' });
  });
  it('시간 불완전(start만)이면 종일로 처리', () => {
    expect(normalizeExclusion({ date: '2026-05-28', start: '12:00' })).toEqual({ date: '2026-05-28' });
  });
  it('정상 시간범위 유지', () => {
    expect(normalizeExclusion({ date: '2026-05-28', start: '12:00', end: '13:00' })).toEqual({ date: '2026-05-28', start: '12:00', end: '13:00' });
  });
  it('불량 입력은 null', () => {
    expect(normalizeExclusion('bad')).toBeNull();
    expect(normalizeExclusion({ date: 'x' } as never)).toBeNull();
  });
});

describe('jobIdToUtcDate', () => {
  it('cap-YYYYMMDDHHMM(KST)을 그 시각의 UTC Date로 환원(-9h)', () => {
    expect(jobIdToUtcDate('cap-202606071430')?.toISOString()).toBe('2026-06-07T05:30:00.000Z');
  });
  it('자정 KST → 전날 UTC', () => {
    expect(jobIdToUtcDate('cap-202606070000')?.toISOString()).toBe('2026-06-06T15:00:00.000Z');
  });
  it('형식 불량 → null', () => {
    expect(jobIdToUtcDate('cap-bad')).toBeNull();
    expect(jobIdToUtcDate('202606071430')).toBeNull();
    expect(jobIdToUtcDate('cap-20260607143')).toBeNull();
    expect(jobIdToUtcDate('')).toBeNull();
  });
  it('M4: job 시각 기준이면 창 경계에서 일관(업로드 지연 무관)', () => {
    const rules: CaptureScheduleRule[] = [{ days: [4], start: '13:00', end: '14:00' }]; // 목 13~14시
    expect(isCaptureActiveNow(rules, false, [], jobIdToUtcDate('cap-202606041350')!)).toBe(true);  // 2026-06-04=목
    expect(isCaptureActiveNow(rules, false, [], jobIdToUtcDate('cap-202606041410')!)).toBe(false);
  });
});
