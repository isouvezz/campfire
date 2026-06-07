import { z } from 'zod';
import { KOREAN_HOLIDAYS } from './korean-holidays';

export interface CaptureScheduleRule {
  days: number[];   // 0(일)~6(토)
  start: string;    // "HH:MM"
  end: string;      // "HH:MM" (배타적, 같은 날)
}

/**
 * 수동 캡쳐 제외 항목.
 * - start/end 모두 없음 = 그 날 종일 제외
 * - start/end 있음 = 그 날 [start, end) 구간만 제외
 * 공휴일 제외 체크와 무관하게 항상 적용된다.
 */
export interface CaptureExclusion {
  date: string;     // "YYYY-MM-DD" (KST)
  start?: string;   // "HH:MM"
  end?: string;     // "HH:MM" (배타적)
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

const CaptureExclusionObjectSchema = z
  .object({
    date: z.string().regex(YMD),
    start: z.string().regex(HHMM).optional(),
    end: z.string().regex(HHMM).optional(),
  })
  .refine((e) => (e.start == null) === (e.end == null), { message: '시작·종료 시간은 함께 지정해야 합니다' })
  .refine((e) => e.start == null || e.start < (e.end as string), { message: 'start는 end보다 앞이어야 합니다' });

// 레거시 문자열("YYYY-MM-DD")은 종일 제외 객체로 정규화하여 하위호환.
export const ManualExclusionsSchema = z
  .array(z.union([z.string().regex(YMD).transform((d) => ({ date: d })), CaptureExclusionObjectSchema]))
  .max(60);

/** 저장된 raw 값(레거시 문자열 또는 객체)을 CaptureExclusion으로 정규화. 불량은 null. */
export function normalizeExclusion(raw: unknown): CaptureExclusion | null {
  if (typeof raw === 'string') return YMD.test(raw) ? { date: raw } : null;
  if (raw && typeof raw === 'object') {
    const e = raw as { date?: unknown; start?: unknown; end?: unknown };
    if (typeof e.date !== 'string' || !YMD.test(e.date)) return null;
    if (
      typeof e.start === 'string' && HHMM.test(e.start) &&
      typeof e.end === 'string' && HHMM.test(e.end) &&
      e.start < e.end
    ) {
      return { date: e.date, start: e.start, end: e.end };
    }
    return { date: e.date }; // 시간 정보가 불완전/불량이면 종일로 안전 처리
  }
  return null;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 캡쳐 jobId(`cap-YYYYMMDDHHMM`, KST 분)를 그 시각의 UTC Date로 환원. 형식 불량이면 null.
 * 서버 POST 검증·클라 stale 트리거 가드가 "업로드/수신 시각"이 아니라 "job 시각" 기준으로
 * 스케줄을 평가하게 해, 창 경계에서 트리거는 활성인데 늦은 업로드가 403되는 누락을 막는다.
 */
export function jobIdToUtcDate(jobId: string): Date | null {
  const m = /^cap-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(jobId);
  if (!m) return null;
  const kstMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  const date = new Date(kstMs - KST_OFFSET_MS); // KST 분 → UTC
  return Number.isNaN(date.getTime()) ? null : date;
}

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
 * - 공휴일 제외 on + 한국 공휴일 → false (자동 공휴일만 이 체크에 의존)
 * - 수동 제외(종일/시간범위)는 excludeHolidays와 무관하게 항상 적용
 * - 규칙 중 하나라도 (요일 일치 ∧ start ≤ HH:MM < end) → true
 */
export function isCaptureActiveNow(
  schedule: CaptureScheduleRule[] | null | undefined,
  excludeHolidays: boolean,
  manualExclusions: ReadonlyArray<string | CaptureExclusion> | null | undefined,
  nowUtc: Date,
): boolean {
  const { dateStr, weekday, hhmm } = kstParts(nowUtc);

  // 한국 공휴일 자동 제외 — 체크 시에만.
  if (excludeHolidays && KOREAN_HOLIDAYS.has(dateStr)) return false;

  // 수동 제외 — 항상 적용 (종일 또는 그 날 시간범위).
  if (Array.isArray(manualExclusions)) {
    for (const raw of manualExclusions) {
      const ex = normalizeExclusion(raw);
      if (!ex || ex.date !== dateStr) continue;
      if (ex.start == null) return false;                          // 종일
      if (ex.start <= hhmm && hhmm < (ex.end as string)) return false; // 시간범위
    }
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
