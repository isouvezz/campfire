import { describe, it, expect } from 'vitest';
import { micLevelFromTimeDomain } from './mic-level';

describe('micLevelFromTimeDomain', () => {
  it('무음(전부 128)은 0', () => {
    expect(micLevelFromTimeDomain(new Uint8Array(16).fill(128))).toBe(0);
  });
  it('최대 진폭(전부 255)은 1로 clamp', () => {
    expect(micLevelFromTimeDomain(new Uint8Array(16).fill(255))).toBe(1);
  });
  it('빈 버퍼는 0(NaN 방지)', () => {
    expect(micLevelFromTimeDomain(new Uint8Array(0))).toBe(0);
  });
  it('약한 신호는 0~1 사이', () => {
    const buf = new Uint8Array(16).fill(128);
    buf[0] = 140; buf[1] = 116;
    const v = micLevelFromTimeDomain(buf);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThanOrEqual(1);
  });
});
