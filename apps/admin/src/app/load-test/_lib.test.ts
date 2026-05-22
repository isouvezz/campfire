import { describe, it, expect } from 'vitest';
import { roomNameOf, formatElapsed, remainingForBot, isCapacityExceeded } from './_lib';

describe('_lib', () => {
  it('roomNameOf', () => {
    expect(roomNameOf('CLASSROOM', 'loadtest-1')).toBe('class-loadtest-1');
    expect(roomNameOf('VOICE', 'voice-loadtest-2')).toBe('voice-voice-loadtest-2');
  });

  it('formatElapsed mm:ss', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(65)).toBe('01:05');
    expect(formatElapsed(3661)).toBe('61:01');
  });

  it('remainingForBot', () => {
    const bot = { capacityMax: 350, runningJobs: [{ publisherCount: 200 }, { publisherCount: 50 }] };
    expect(remainingForBot(bot)).toBe(100);
  });

  it('isCapacityExceeded', () => {
    expect(isCapacityExceeded(100, 99)).toBe(true);
    expect(isCapacityExceeded(100, 100)).toBe(false);
    expect(isCapacityExceeded(0, 100)).toBe(false); // 0명은 검증 의미 없음
  });
});
