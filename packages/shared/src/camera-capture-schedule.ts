import { z } from 'zod';
import { KOREAN_HOLIDAYS } from './korean-holidays';

export interface CaptureScheduleRule {
  days: number[];   // 0(일)~6(토)
  start: string;    // "HH:MM"
  end: string;      // "HH:MM" (배타적, 같은 날)
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export const CaptureScheduleRuleSchema = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    start: z.string().regex(HHMM),
    end: z.string().regex(HHMM),
  })
  .refine((r) => r.start < r.end, { message: 'start는 end보다 앞이어야 합니다' });

export const CaptureScheduleSchema = z.array(CaptureScheduleRuleSchema).max(20);
export const ManualHolidaysSchema = z.array(z.string().regex(YMD)).max(60);

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function kstParts(nowUtc: Date): { dateStr: string; weekday: number; hhmm: string } {
  const kst = new Date(nowUtc.getTime() + KST_OFFSET_MS);
  return {
    dateStr: kst.toISOString().slice(0, 10), // YYYY-MM-DD (KST)
    weekday: kst.getUTCDay(),                 // shift 후 UTC getter → KST 요일
    hhmm: kst.toISOString().slice(11, 16),    // "HH:MM" (KST)
  };
}

/**
 * KST 기준 지금 캡쳐 스케줄이 활성인지. 마스터 on/off(cameraCaptureEnabled)는 호출부에서 AND.
 * - schedule 비어있음/형식불량 → false
 * - 공휴일 제외 on + (한국 공휴일 ∪ 수동 제외일)에 해당 → false
 * - 규칙 중 하나라도 (요일 일치 ∧ start ≤ HH:MM < end) → true
 */
export function isCaptureActiveNow(
  schedule: CaptureScheduleRule[] | null | undefined,
  excludeHolidays: boolean,
  manualHolidays: string[] | null | undefined,
  nowUtc: Date,
): boolean {
  const { dateStr, weekday, hhmm } = kstParts(nowUtc);
  if (excludeHolidays) {
    if (KOREAN_HOLIDAYS.has(dateStr)) return false;
    if (Array.isArray(manualHolidays) && manualHolidays.includes(dateStr)) return false;
  }
  if (!Array.isArray(schedule) || schedule.length === 0) return false;
  return schedule.some(
    (r) =>
      r != null &&
      Array.isArray(r.days) &&
      r.days.includes(weekday) &&
      typeof r.start === 'string' &&
      typeof r.end === 'string' &&
      r.start <= hhmm &&
      hhmm < r.end,
  );
}
