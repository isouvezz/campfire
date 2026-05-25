const KST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toKSTDate(date: Date): string {
  return KST_FORMATTER.format(date);
}

export function isSameKSTDate(a: Date, b: Date): boolean {
  return toKSTDate(a) === toKSTDate(b);
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' → 해당 일 KST 00:00:00 시점의 UTC Date. 형식 불일치 또는 존재하지 않는 날짜 시 null. */
export function parseKstDateToUtc(s: string): Date | null {
  const m = YMD_RE.exec(s);
  if (!m) return null;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const dt = new Date(utc);
  if (
    dt.getUTCFullYear() !== Number(m[1]) ||
    dt.getUTCMonth() !== Number(m[2]) - 1 ||
    dt.getUTCDate() !== Number(m[3])
  ) {
    return null;
  }
  return new Date(utc - KST_OFFSET_MS);
}

/** UTC Date → 'YYYY-MM-DD' (KST 기준 일자). */
export function formatUtcToKstDateString(d: Date): string {
  const kst = new Date(d.getTime() + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const mo = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const da = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

/** 'YYYY-MM-DD' → 해당 일 KST 23:59:59.999 시점의 UTC Date (range 끝 inclusive 용). */
export function kstDayEndUtc(s: string): Date | null {
  const start = parseKstDateToUtc(s);
  if (!start) return null;
  return new Date(start.getTime() + ONE_DAY_MS - 1);
}
