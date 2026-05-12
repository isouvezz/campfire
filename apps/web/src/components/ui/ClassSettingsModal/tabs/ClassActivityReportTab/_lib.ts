import type { ActivityReportResponseDto } from '@campfire/shared';

export type Preset = '7d' | '30d' | '90d' | 'custom';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const BOM = '﻿';

/** Date 객체를 KST 기준 YYYY-MM-DD 문자열로 변환 (UTC + 9h). */
function toKstDateString(d: Date): string {
  const kst = new Date(d.getTime() + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * preset → { start, end } (KST YYYY-MM-DD).
 * end는 exclusive (오늘 + 1일).
 * 7d: 오늘 포함 7일 → start=6일전, end=내일.
 */
export function presetToRange(
  preset: Exclude<Preset, 'custom'>,
  now: Date = new Date(),
): { start: string; end: string } {
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  const endUtc = new Date(now.getTime() + ONE_DAY_MS);
  const startUtc = new Date(endUtc.getTime() - days * ONE_DAY_MS);
  return {
    start: toKstDateString(startUtc),
    end: toKstDateString(endUtc),
  };
}

/** ms → "Xh Ym" 또는 "Ym". 1분 미만 "0m". */
export function formatMinutes(ms: number): string {
  if (ms < 60_000) return '0m';
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

/** 출석률 "N%" 또는 totalDays=0이면 "-". */
export function computeAttendanceRate(attendedDays: number, totalDays: number): string {
  if (totalDays === 0) return '-';
  return `${Math.round((attendedDays / totalDays) * 100)}%`;
}

/** 파일 시스템 위험 문자 underscore 치환 ( / \ : * ? " < > | ). */
export function sanitizeFilename(name: string): string {
  return name.replace(/[/\\:*?"<>|]/g, '_');
}

/**
 * 리포트 → CSV (BOM 포함, Excel 한글 호환).
 * 컬럼 13개.
 */
export function toCsv(
  report: ActivityReportResponseDto,
  className: string,
): { content: string; filename: string } {
  const headers = [
    '이름',
    '역할',
    '활동시간(분)',
    '메시지수',
    '비디오시간(분)',
    '채널1',
    '채널1시간(분)',
    '채널2',
    '채널2시간(분)',
    '채널3',
    '채널3시간(분)',
    '출석일수',
    '전체일수',
  ];

  const rows = report.data.members.map((m) => {
    const tc = m.topChannels;
    return [
      m.name,
      m.role,
      String(Math.round(m.activityMs / 60_000)),
      String(m.messageCount),
      String(Math.round(m.videoMs / 60_000)),
      tc[0]?.channelName ?? '',
      tc[0] ? String(Math.round(tc[0].dwellMs / 60_000)) : '',
      tc[1]?.channelName ?? '',
      tc[1] ? String(Math.round(tc[1].dwellMs / 60_000)) : '',
      tc[2]?.channelName ?? '',
      tc[2] ? String(Math.round(tc[2].dwellMs / 60_000)) : '',
      String(m.attendedDays),
      String(report.data.range.totalDays),
    ];
  });

  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [headers, ...rows].map((r) => r.map(escape).join(','));
  const content = BOM + lines.join('\n');
  const filename = `${sanitizeFilename(className)}-activity-report-${report.data.range.start}-${report.data.range.end}.csv`;

  return { content, filename };
}

/** 막대 width % (0~100). value/max 비율. max=0이거나 value<=0이면 0. */
export function barWidthPercent(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.min(100, Math.round((value / max) * 100));
}

/** ISO 시각 → KST "MM-DD HH:mm" 표현. null → "-". */
export function formatKstDateTime(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mi = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}
