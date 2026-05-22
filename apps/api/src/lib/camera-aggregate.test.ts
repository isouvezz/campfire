import { describe, it, expect } from 'vitest';
import { aggregateCameraByUser, shouldAlert, offMinutes } from './camera-aggregate.js';

describe('aggregateCameraByUser', () => {
  it('단일 디바이스 ON/OFF 그대로', () => {
    const m = aggregateCameraByUser([
      { identity: 'u1', cameraOn: true },
      { identity: 'u2', cameraOn: false },
    ]);
    expect(m.get('u1')).toBe(true);
    expect(m.get('u2')).toBe(false);
  });

  it('멀티디바이스 — 하나라도 ON이면 ON', () => {
    const m = aggregateCameraByUser([
      { identity: 'u1', cameraOn: false },              // PC publisher 카메라 off
      { identity: 'u1:viewer-aa', cameraOn: false },    // viewer (카메라 없음)
      { identity: 'u1:viewer-bb', cameraOn: true },     // 모바일에서 카메라 on
    ]);
    expect(m.get('u1')).toBe(true);
  });

  it('모든 디바이스 OFF면 OFF', () => {
    const m = aggregateCameraByUser([
      { identity: 'u1', cameraOn: false },
      { identity: 'u1:viewer-aa', cameraOn: false },
    ]);
    expect(m.get('u1')).toBe(false);
  });
});

describe('shouldAlert', () => {
  const now = new Date('2026-05-22T10:00:00Z');

  it('OFF + 임계 초과 + 미알림 → true', () => {
    const off = new Date(now.getTime() - 6 * 60000); // 6분 전
    expect(shouldAlert({ isOn: false, lastOffAt: off, alertedAt: null }, 300, now)).toBe(true);
  });

  it('OFF지만 임계 미달 → false', () => {
    const off = new Date(now.getTime() - 4 * 60000); // 4분 전, 임계 5분
    expect(shouldAlert({ isOn: false, lastOffAt: off, alertedAt: null }, 300, now)).toBe(false);
  });

  it('이미 알림 발송(alertedAt) → false', () => {
    const off = new Date(now.getTime() - 10 * 60000);
    expect(shouldAlert({ isOn: false, lastOffAt: off, alertedAt: new Date() }, 300, now)).toBe(false);
  });

  it('카메라 ON이면 → false', () => {
    expect(shouldAlert({ isOn: true, lastOffAt: null, alertedAt: null }, 300, now)).toBe(false);
  });

  it('정확히 임계 경계는 발송', () => {
    const off = new Date(now.getTime() - 300 * 1000);
    expect(shouldAlert({ isOn: false, lastOffAt: off, alertedAt: null }, 300, now)).toBe(true);
  });
});

describe('offMinutes', () => {
  const now = new Date('2026-05-22T10:00:00Z');
  it('경과 분 내림', () => {
    expect(offMinutes(new Date(now.getTime() - 7 * 60000 - 30000), now)).toBe(7);
  });
  it('lastOffAt 없으면 0', () => {
    expect(offMinutes(null, now)).toBe(0);
  });
});
