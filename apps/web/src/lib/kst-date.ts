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
