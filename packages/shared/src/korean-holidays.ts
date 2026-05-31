/**
 * 한국 공휴일(관공서 공휴일에 관한 규정 기준, 대체공휴일·음력 포함).
 * 카메라 자동 캡쳐 "공휴일 제외"에서 사용. KST 기준 YYYY-MM-DD.
 * 연 1회 PR로 갱신 — 배포 필요.
 */
export interface KoreanHoliday {
  date: string; // YYYY-MM-DD (KST)
  name: string;
}

/** 등록된 한국 공휴일 목록(날짜+이름). 평가용 Set은 아래에서 파생. */
export const KOREAN_HOLIDAYS_LIST: readonly KoreanHoliday[] = [
  // 2026
  { date: '2026-01-01', name: '신정' },
  { date: '2026-02-16', name: '설날 연휴' },
  { date: '2026-02-17', name: '설날' },
  { date: '2026-02-18', name: '설날 연휴' },
  { date: '2026-03-01', name: '삼일절' },
  { date: '2026-03-02', name: '삼일절 대체공휴일' },
  { date: '2026-05-05', name: '어린이날' },
  { date: '2026-05-24', name: '부처님오신날' },
  { date: '2026-05-25', name: '부처님오신날 대체공휴일' },
  { date: '2026-06-03', name: '제9회 전국동시지방선거' },
  { date: '2026-06-06', name: '현충일' },
  { date: '2026-08-15', name: '광복절' },
  { date: '2026-08-17', name: '광복절 대체공휴일' },
  { date: '2026-09-24', name: '추석 연휴' },
  { date: '2026-09-25', name: '추석' },
  { date: '2026-09-26', name: '추석 연휴' },
  { date: '2026-10-03', name: '개천절' },
  { date: '2026-10-05', name: '개천절 대체공휴일' },
  { date: '2026-10-09', name: '한글날' },
  { date: '2026-12-25', name: '성탄절' },
  // 2027
  { date: '2027-01-01', name: '신정' },
  { date: '2027-02-06', name: '설날 연휴' },
  { date: '2027-02-07', name: '설날' },
  { date: '2027-02-08', name: '설날 연휴' },
  { date: '2027-02-09', name: '설날 대체공휴일' },
  { date: '2027-03-01', name: '삼일절' },
  { date: '2027-05-05', name: '어린이날' },
  { date: '2027-05-13', name: '부처님오신날' },
  { date: '2027-06-06', name: '현충일' },
  { date: '2027-08-15', name: '광복절' },
  { date: '2027-08-16', name: '광복절 대체공휴일' },
  { date: '2027-09-14', name: '추석 연휴' },
  { date: '2027-09-15', name: '추석' },
  { date: '2027-09-16', name: '추석 연휴' },
  { date: '2027-10-03', name: '개천절' },
  { date: '2027-10-04', name: '개천절 대체공휴일' },
  { date: '2027-10-09', name: '한글날' },
  { date: '2027-10-11', name: '한글날 대체공휴일' },
  { date: '2027-12-25', name: '성탄절' },
  { date: '2027-12-27', name: '성탄절 대체공휴일' },
];

/** 공휴일 제외 평가용 날짜 Set(LIST에서 파생). */
export const KOREAN_HOLIDAYS: ReadonlySet<string> = new Set(KOREAN_HOLIDAYS_LIST.map((h) => h.date));

/** 특정 연도의 공휴일만 날짜순으로. (설정 UI 안내용) */
export function holidaysForYear(year: number): KoreanHoliday[] {
  const prefix = `${year}-`;
  return KOREAN_HOLIDAYS_LIST.filter((h) => h.date.startsWith(prefix));
}
