import { describe, it, expect } from 'vitest';
import { selectActiveClassIds } from './camera-capture-trigger.js';

const thu14 = new Date('2026-05-28T05:00:00Z'); // 목 14:00 KST

describe('selectActiveClassIds', () => {
  it('스케줄 창 안 클래스만 추린다', () => {
    const classes = [
      { id: 'a', cameraCaptureSchedule: [{ days: [4], start: '09:00', end: '18:00' }], cameraCaptureExcludeHolidays: false, cameraCaptureManualHolidays: [] },
      { id: 'b', cameraCaptureSchedule: [{ days: [4], start: '18:00', end: '20:00' }], cameraCaptureExcludeHolidays: false, cameraCaptureManualHolidays: [] },
      { id: 'c', cameraCaptureSchedule: [], cameraCaptureExcludeHolidays: false, cameraCaptureManualHolidays: [] },
    ];
    expect(selectActiveClassIds(classes, thu14)).toEqual(['a']);
  });
});
