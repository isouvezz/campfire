import { describe, expect, it } from 'vitest';

import { isTerminalSlotStatus } from './useStt';

describe('isTerminalSlotStatus', () => {
  it('403 → terminal (권한/플래그 거부, 재시도 무의미)', () => {
    expect(isTerminalSlotStatus(403)).toBe(true);
  });

  it('503(POOL_FULL/STT_DISABLED) / 500 / 네트워크류 → terminal 아님 (backoff 재시도 대상)', () => {
    expect(isTerminalSlotStatus(503)).toBe(false);
    expect(isTerminalSlotStatus(500)).toBe(false);
    expect(isTerminalSlotStatus(429)).toBe(false);
    expect(isTerminalSlotStatus(401)).toBe(false);
  });
});
