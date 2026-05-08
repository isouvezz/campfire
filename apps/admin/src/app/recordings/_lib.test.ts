import { describe, expect, it } from 'vitest';
import {
  STATUS_LABEL,
  getStatusMeta,
  getStatusSuffix,
  formatFileSize,
  formatDurationMs,
  formatStartedAt,
  isPlayable,
  isInFlight,
  buildRecordingsListUrl,
} from './_lib';

describe('STATUS_LABEL / getStatusMeta', () => {
  it('every RecordingStatus has Korean text and a className', () => {
    for (const s of ['STARTING', 'ACTIVE', 'ENDING', 'COMPLETED', 'FAILED', 'ABORTED'] as const) {
      const meta = getStatusMeta(s);
      expect(meta.text).toBeTruthy();
      expect(meta.className).toBeTruthy();
    }
  });

  it('ACTIVE animates (live recording badge pulses)', () => {
    expect(STATUS_LABEL.ACTIVE.className).toContain('animate-pulse');
  });

  it('COMPLETED uses emerald palette (success), FAILED uses amber (warning)', () => {
    expect(STATUS_LABEL.COMPLETED.className).toContain('emerald');
    expect(STATUS_LABEL.FAILED.className).toContain('amber');
  });

  it('ABORTED uses orange (manually stopped, distinct from FAILED)', () => {
    expect(STATUS_LABEL.ABORTED.className).toContain('orange');
  });
});

describe('getStatusSuffix', () => {
  it('appends "(관리자)" only for ABORTED + ADMIN_EMERGENCY combination', () => {
    expect(getStatusSuffix('ABORTED', 'ADMIN_EMERGENCY')).toBe(' (관리자)');
  });

  it('omits suffix when AUTO triggered, even if ABORTED', () => {
    expect(getStatusSuffix('ABORTED', 'AUTO')).toBe('');
  });

  it('omits suffix for any non-ABORTED status', () => {
    expect(getStatusSuffix('COMPLETED', 'ADMIN_EMERGENCY')).toBe('');
    expect(getStatusSuffix('FAILED', 'ADMIN_EMERGENCY')).toBe('');
    expect(getStatusSuffix('ACTIVE', 'ADMIN_EMERGENCY')).toBe('');
  });
});

describe('formatFileSize', () => {
  it('returns em-dash for null / empty / non-finite', () => {
    expect(formatFileSize(null)).toBe('—');
    expect(formatFileSize('')).toBe('—');
    expect(formatFileSize('not-a-number')).toBe('—');
  });

  it('formats bytes under 1KiB as raw bytes (no fractional part)', () => {
    expect(formatFileSize('0')).toBe('0 B');
    expect(formatFileSize('512')).toBe('512 B');
    expect(formatFileSize('1023')).toBe('1023 B');
  });

  it('formats KiB / MiB / GiB at unit boundaries', () => {
    expect(formatFileSize('1024')).toBe('1.0 KB');
    expect(formatFileSize('1536')).toBe('1.5 KB');
    expect(formatFileSize(String(1024 * 1024))).toBe('1.0 MB');
    expect(formatFileSize(String(1024 * 1024 * 1024))).toBe('1.0 GB');
    expect(formatFileSize(String(2.5 * 1024 * 1024 * 1024))).toBe('2.5 GB');
  });

  it('accepts BIGINT-style stringified numbers (file_size column)', () => {
    expect(formatFileSize('123456789')).toBe('117.7 MB');
  });
});

describe('formatDurationMs', () => {
  it('returns em-dash for null / 0 / negative (zero-duration is meaningless)', () => {
    expect(formatDurationMs(null)).toBe('—');
    expect(formatDurationMs(0)).toBe('—');
    expect(formatDurationMs(-1000)).toBe('—');
  });

  it('uses m:ss format under 1 hour', () => {
    expect(formatDurationMs(1000)).toBe('0:01');
    expect(formatDurationMs(60_000)).toBe('1:00');
    expect(formatDurationMs(125_000)).toBe('2:05');
    // 59:59 — boundary just under 1 hour
    expect(formatDurationMs((59 * 60 + 59) * 1000)).toBe('59:59');
  });

  it('switches to h:mm:ss at 1 hour boundary', () => {
    expect(formatDurationMs(60 * 60 * 1000)).toBe('1:00:00');
    expect(formatDurationMs(2 * 60 * 60 * 1000 + 5 * 60 * 1000 + 30 * 1000)).toBe('2:05:30');
  });

  it('zero-pads minutes and seconds in h:mm:ss form', () => {
    expect(formatDurationMs(60 * 60 * 1000 + 5 * 1000)).toBe('1:00:05');
    expect(formatDurationMs(3 * 60 * 60 * 1000 + 9 * 60 * 1000 + 1 * 1000)).toBe('3:09:01');
  });
});

describe('formatStartedAt', () => {
  // Construct local-time Date, round-trip through ISO so result is independent
  // of the test environment's TZ offset.
  it('formats afternoon hours with 오후 + 12-hour clock', () => {
    const iso = new Date(2026, 4, 9, 15, 30).toISOString(); // May 9, 15:30 local
    expect(formatStartedAt(iso)).toBe('5월 9일 오후 3:30');
  });

  it('formats morning hours with 오전', () => {
    const iso = new Date(2026, 0, 1, 9, 5).toISOString(); // Jan 1, 09:05 local
    expect(formatStartedAt(iso)).toBe('1월 1일 오전 9:05');
  });

  it('treats midnight (00:xx) as 오전 12:xx', () => {
    const iso = new Date(2026, 5, 15, 0, 0).toISOString();
    expect(formatStartedAt(iso)).toBe('6월 15일 오전 12:00');
  });

  it('treats noon (12:xx) as 오후 12:xx', () => {
    const iso = new Date(2026, 11, 31, 12, 0).toISOString();
    expect(formatStartedAt(iso)).toBe('12월 31일 오후 12:00');
  });

  it('zero-pads minutes (single digit)', () => {
    const iso = new Date(2026, 4, 9, 14, 7).toISOString();
    expect(formatStartedAt(iso)).toBe('5월 9일 오후 2:07');
  });
});

describe('isPlayable', () => {
  it('COMPLETED or ABORTED with fileKey is playable', () => {
    expect(isPlayable('COMPLETED', 'recordings/abc.mp4')).toBe(true);
    expect(isPlayable('ABORTED', 'recordings/x.mp4')).toBe(true);
  });

  it('returns false when fileKey is null even if status is COMPLETED', () => {
    expect(isPlayable('COMPLETED', null)).toBe(false);
    expect(isPlayable('ABORTED', null)).toBe(false);
  });

  it('returns false for in-flight statuses regardless of fileKey', () => {
    expect(isPlayable('STARTING', 'k')).toBe(false);
    expect(isPlayable('ACTIVE', 'k')).toBe(false);
    expect(isPlayable('ENDING', 'k')).toBe(false);
  });

  it('returns false for FAILED (no playable artifact)', () => {
    expect(isPlayable('FAILED', null)).toBe(false);
    expect(isPlayable('FAILED', 'k')).toBe(false);
  });
});

describe('isInFlight', () => {
  it('returns true for STARTING/ACTIVE/ENDING', () => {
    expect(isInFlight('STARTING')).toBe(true);
    expect(isInFlight('ACTIVE')).toBe(true);
    expect(isInFlight('ENDING')).toBe(true);
  });

  it('returns false for terminal states (COMPLETED/FAILED/ABORTED)', () => {
    expect(isInFlight('COMPLETED')).toBe(false);
    expect(isInFlight('FAILED')).toBe(false);
    expect(isInFlight('ABORTED')).toBe(false);
  });
});

describe('buildRecordingsListUrl', () => {
  it('returns base URL when filter is "all"', () => {
    expect(buildRecordingsListUrl('all')).toBe('/admin/api/v1/admin/recordings');
  });

  it('returns base URL when filter is empty string', () => {
    expect(buildRecordingsListUrl('')).toBe('/admin/api/v1/admin/recordings');
  });

  it('appends ?classId= for specific class filter', () => {
    expect(buildRecordingsListUrl('class-abc')).toBe('/admin/api/v1/admin/recordings?classId=class-abc');
  });

  it('URL-encodes classId values containing special characters', () => {
    expect(buildRecordingsListUrl('class abc/01'))
      .toBe('/admin/api/v1/admin/recordings?classId=class%20abc%2F01');
  });
});
