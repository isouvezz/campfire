import { describe, it, expect } from 'vitest';
import { selectRecordingsToStop } from './recording-schedule-stop.js';

const thu14 = new Date('2026-05-28T05:00:00Z'); // 목 14:00 KST

describe('selectRecordingsToStop', () => {
  it('스케줄 창이 끝난 녹화만 추린다', () => {
    const rows = [
      { id: 'r1', egressId: 'e1', class: { recordingSchedule: [{ days: [4], start: '10:00', end: '13:00' }] } }, // 끝남 → stop
      { id: 'r2', egressId: 'e2', class: { recordingSchedule: [{ days: [4], start: '13:00', end: '18:00' }] } }, // 창 안 → 유지
      { id: 'r3', egressId: 'e3', class: { recordingSchedule: [] } },                                            // 무스케줄 → 유지
      { id: 'r4', egressId: 'e4', class: { recordingSchedule: 'broken' } },                                      // 깨짐 → 유지
    ];
    expect(selectRecordingsToStop(rows, thu14)).toEqual([{ id: 'r1', egressId: 'e1' }]);
  });
});
