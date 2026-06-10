import { describe, it, expect } from 'vitest';
import { monitorClipKey, MONITOR_CLIP_DURATION_MS } from './monitor-clip';

describe('monitorClipKey', () => {
  it('classId/날짜(KST)/userId/requestId.webm 경로를 만든다', () => {
    const at = new Date('2026-06-10T01:05:00.000Z'); // KST 10:05
    expect(monitorClipKey('cls-1', 'user-9', 'req-abc', at)).toBe(
      'monitor-clips/cls-1/2026-06-10/user-9/req-abc.webm',
    );
  });
  it('UTC 자정 직후도 KST 날짜로 환산한다', () => {
    const at = new Date('2026-06-09T15:30:00.000Z'); // KST 06-10 00:30
    expect(monitorClipKey('c', 'u', 'r', at)).toBe('monitor-clips/c/2026-06-10/u/r.webm');
  });
  it('클립 길이 상수는 5~10초 범위', () => {
    expect(MONITOR_CLIP_DURATION_MS).toBeGreaterThanOrEqual(5000);
    expect(MONITOR_CLIP_DURATION_MS).toBeLessThanOrEqual(10000);
  });
});
