import { describe, it, expect } from 'vitest';
import { toCron, fromCron, formatSchedule } from './_lib';

describe('toCron', () => {
  it('매일 09:00', () => {
    expect(toCron({ freq: 'daily', days: [], hour: 9, minute: 0 })).toBe('0 9 * * *');
  });
  it('평일 09:00', () => {
    expect(toCron({ freq: 'weekly', days: [1, 2, 3, 4, 5], hour: 9, minute: 0 })).toBe('0 9 * * 1,2,3,4,5');
  });
  it('주말 10:30', () => {
    expect(toCron({ freq: 'weekly', days: [0, 6], hour: 10, minute: 30 })).toBe('30 10 * * 0,6');
  });
  it('월수금 14:00 (sort 보장)', () => {
    expect(toCron({ freq: 'weekly', days: [5, 1, 3], hour: 14, minute: 0 })).toBe('0 14 * * 1,3,5');
  });
});

describe('fromCron', () => {
  it('매일', () => {
    expect(fromCron('0 9 * * *')).toEqual({ freq: 'daily', days: [], hour: 9, minute: 0 });
  });
  it('평일', () => {
    expect(fromCron('0 9 * * 1,2,3,4,5')).toEqual({ freq: 'weekly', days: [1, 2, 3, 4, 5], hour: 9, minute: 0 });
  });
  it('주말', () => {
    expect(fromCron('30 10 * * 0,6')).toEqual({ freq: 'weekly', days: [0, 6], hour: 10, minute: 30 });
  });
  it('범위 표기 1-5 도 평일로 파싱', () => {
    expect(fromCron('0 9 * * 1-5')).toEqual({ freq: 'weekly', days: [1, 2, 3, 4, 5], hour: 9, minute: 0 });
  });
  it('preset 아닌 cron은 null', () => {
    expect(fromCron('*/5 * * * *')).toBeNull();
    expect(fromCron('0 9 1 * *')).toBeNull();
    expect(fromCron('invalid')).toBeNull();
  });
});

describe('formatSchedule', () => {
  it('매일 09:00 → 매일 09:00', () => {
    expect(formatSchedule({ freq: 'daily', days: [], hour: 9, minute: 0 })).toBe('매일 09:00');
  });
  it('평일 09:00', () => {
    expect(formatSchedule({ freq: 'weekly', days: [1, 2, 3, 4, 5], hour: 9, minute: 0 })).toBe('평일 09:00');
  });
  it('주말 10:30', () => {
    expect(formatSchedule({ freq: 'weekly', days: [0, 6], hour: 10, minute: 30 })).toBe('주말 10:30');
  });
  it('월·수·금 14:00', () => {
    expect(formatSchedule({ freq: 'weekly', days: [1, 3, 5], hour: 14, minute: 0 })).toBe('월·수·금 14:00');
  });
  it('일 22:00 (단일 요일)', () => {
    expect(formatSchedule({ freq: 'weekly', days: [0], hour: 22, minute: 0 })).toBe('매주 일 22:00');
  });
});
