// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { installConsoleCapture, getConsoleEntries, _resetConsoleBuffer } from './console-buffer';

describe('console capture', () => {
  beforeEach(() => _resetConsoleBuffer());

  it('console.error/warn를 버퍼에 적재하고 원본도 호출', () => {
    const origErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    installConsoleCapture();
    console.error('boom', 42);
    console.warn('careful');
    const out = getConsoleEntries();
    expect(out.map((e) => e.level)).toEqual(['error', 'warn']);
    expect(out[0]!.message).toContain('boom');
    origErr.mockRestore();
  });

  it('두 번 install해도 한 번만 패치 (중복 적재 없음)', () => {
    installConsoleCapture();
    installConsoleCapture();
    console.error('once');
    expect(getConsoleEntries().filter((e) => e.message.includes('once'))).toHaveLength(1);
  });
});
