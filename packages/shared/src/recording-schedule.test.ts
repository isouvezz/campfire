import { describe, it, expect } from 'vitest';
import { isOutsideRecordingWindow } from './recording-schedule';

// KST 시각 → UTC Date. 2026-05-28(목) 14:00 KST = 2026-05-28T05:00:00Z
const kst = (iso: string) => new Date(new Date(`${iso}+09:00`).toISOString());
const thuRule = [{ days: [4], start: '10:00', end: '13:00' }];

describe('isOutsideRecordingWindow', () => {
  it('창 안(목 12:00)이면 false', () => {
    expect(isOutsideRecordingWindow(thuRule, kst('2026-05-28T12:00:00'))).toBe(false);
  });
  it('창 밖(목 14:00)이면 true', () => {
    expect(isOutsideRecordingWindow(thuRule, kst('2026-05-28T14:00:00'))).toBe(true);
  });
  it('빈 스케줄이면 false(차단·종료 안 함)', () => {
    expect(isOutsideRecordingWindow([], kst('2026-05-28T14:00:00'))).toBe(false);
    expect(isOutsideRecordingWindow(null, kst('2026-05-28T14:00:00'))).toBe(false);
  });
  it('깨진 스케줄이면 false(보수적)', () => {
    expect(isOutsideRecordingWindow('nope', kst('2026-05-28T14:00:00'))).toBe(false);
    expect(isOutsideRecordingWindow([{ days: [9], start: 'x', end: 'y' }], kst('2026-05-28T14:00:00'))).toBe(false);
  });
});
