import { describe, it, expect } from 'vitest';
import {
  presetToRange,
  formatMinutes,
  computeAttendanceRate,
  toCsv,
  sanitizeFilename,
  barWidthPercent,
  formatKstDateTime,
} from './_lib';
import type { ActivityReportResponseDto } from '@campfire/shared';

describe('presetToRange', () => {
  it('7d → 7일 전부터 내일까지 (오늘 포함)', () => {
    const now = new Date('2026-05-12T15:00:00+09:00');
    const r = presetToRange('7d', now);
    expect(r.start).toBe('2026-05-06');
    expect(r.end).toBe('2026-05-13');
  });
  it('30d → 30일 전부터 내일까지', () => {
    const now = new Date('2026-05-12T15:00:00+09:00');
    const r = presetToRange('30d', now);
    expect(r.start).toBe('2026-04-13');
    expect(r.end).toBe('2026-05-13');
  });
  it('90d → 90일 전부터 내일까지', () => {
    const now = new Date('2026-05-12T15:00:00+09:00');
    const r = presetToRange('90d', now);
    expect(r.start).toBe('2026-02-12');
    expect(r.end).toBe('2026-05-13');
  });
});

describe('formatMinutes', () => {
  it('0ms → "0m"', () => {
    expect(formatMinutes(0)).toBe('0m');
  });
  it('59초 → "0m"', () => {
    expect(formatMinutes(59_000)).toBe('0m');
  });
  it('1분 → "1m"', () => {
    expect(formatMinutes(60_000)).toBe('1m');
  });
  it('1시간 → "1h 0m"', () => {
    expect(formatMinutes(60 * 60_000)).toBe('1h 0m');
  });
  it('5시간 22분 → "5h 22m"', () => {
    expect(formatMinutes((5 * 60 + 22) * 60_000)).toBe('5h 22m');
  });
});

describe('computeAttendanceRate', () => {
  it('출석 7일 / 전체 7일 → 100%', () => {
    expect(computeAttendanceRate(7, 7)).toBe('100%');
  });
  it('출석 3일 / 전체 7일 → 43%', () => {
    expect(computeAttendanceRate(3, 7)).toBe('43%');
  });
  it('전체 0일 → "-"', () => {
    expect(computeAttendanceRate(0, 0)).toBe('-');
  });
});

describe('sanitizeFilename', () => {
  it('일반 클래스명 통과', () => {
    expect(sanitizeFilename('backend-5')).toBe('backend-5');
  });
  it('한글 통과', () => {
    expect(sanitizeFilename('백엔드 5기')).toBe('백엔드 5기');
  });
  it('file system 위험 문자 underscore 치환', () => {
    expect(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
  });
});

describe('toCsv', () => {
  const baseReport: ActivityReportResponseDto = {
    data: {
      range: { start: '2026-05-06', end: '2026-05-13', totalDays: 7 },
      members: [
        {
          userId: 'u1',
          name: '김강사',
          avatarUrl: null,
          role: 'INSTRUCTOR',
          activityMs: (5 * 60 + 22) * 60_000,
          messageCount: 34,
          videoMs: (2 * 60 + 15) * 60_000,
          topChannels: [
            { channelId: 'c1', channelName: '공지', dwellMs: 60 * 60_000 },
            { channelId: 'c2', channelName: '일반', dwellMs: 30 * 60_000 },
          ],
          attendedDays: 7,
          loungeDurationSec: 0,
          voiceDurationSec: 0,
          videoLectureDurationSec: 0,
          chatChannelDurationSec: 0,
        },
      ],
      channelPopularity: [],
    },
  };

  it('BOM 포함', () => {
    const { content } = toCsv(baseReport, '백엔드 5기');
    expect(content.charCodeAt(0)).toBe(0xfeff);
  });

  it('헤더 13개 컬럼', () => {
    const { content } = toCsv(baseReport, '백엔드 5기');
    const lines = content.split('\n');
    const headers = lines[0]!.replace(/^﻿/, '').split(',');
    expect(headers).toHaveLength(13);
    expect(headers[0]).toBe('"이름"');
  });

  it('데이터 행 escape + 분 단위 변환', () => {
    const { content } = toCsv(baseReport, '백엔드 5기');
    const dataRow = content.split('\n')[1]!;
    expect(dataRow).toContain('"김강사"');
    expect(dataRow).toContain('"INSTRUCTOR"');
    expect(dataRow).toContain('"322"');
    expect(dataRow).toContain('"34"');
    expect(dataRow).toContain('"135"');
    expect(dataRow).toContain('"공지"');
    expect(dataRow).toContain('"60"');
    expect(dataRow).toContain('"일반"');
    expect(dataRow).toContain('"30"');
  });

  it('파일명 sanitize + 기간 포함', () => {
    const { filename } = toCsv(baseReport, 'cls/with*slash');
    expect(filename).toBe('cls_with_slash-activity-report-2026-05-06-2026-05-13.csv');
  });

  it('쌍따옴표 escape', () => {
    const reportWithQuote: ActivityReportResponseDto = {
      ...baseReport,
      data: {
        ...baseReport.data,
        members: [{ ...baseReport.data.members[0]!, name: '김 "강사"' }],
      },
    };
    const { content } = toCsv(reportWithQuote, 'cls');
    expect(content).toContain('"김 ""강사"""');
  });
});

describe('barWidthPercent', () => {
  it('max=0이면 0%', () => {
    expect(barWidthPercent(0, 0)).toBe(0);
    expect(barWidthPercent(100, 0)).toBe(0);
  });
  it('value=0이면 0%', () => {
    expect(barWidthPercent(0, 1000)).toBe(0);
  });
  it('value < max', () => {
    expect(barWidthPercent(300, 1000)).toBe(30);
  });
  it('value === max', () => {
    expect(barWidthPercent(1000, 1000)).toBe(100);
  });
  it('value > max → 100%로 cap', () => {
    expect(barWidthPercent(1500, 1000)).toBe(100);
  });
});

describe('formatKstDateTime', () => {
  it('UTC 02:42 → "05-12 11:42"', () => {
    expect(formatKstDateTime('2026-05-12T02:42:00Z')).toBe('05-12 11:42');
  });
  it('null → "-"', () => {
    expect(formatKstDateTime(null)).toBe('-');
  });
});
