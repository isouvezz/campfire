// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSustainedDisconnect } from './useSustainedDisconnect';

afterEach(() => {
  vi.useRealTimers();
});

describe('useSustainedDisconnect', () => {
  it('disconnected=false면 항상 false (배너 숨김)', () => {
    const { result } = renderHook(() => useSustainedDisconnect(false, 2500));
    expect(result.current).toBe(false);
  });

  it('disconnected=true여도 delay 경과 전엔 false, 경과 후 true', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSustainedDisconnect(true, 2500));
    expect(result.current).toBe(false); // 초기 연결 핸드셰이크 동안 숨김
    act(() => { vi.advanceTimersByTime(2499); });
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toBe(true);
  });

  it('delay 전에 재연결되면(true→false) 끝까지 표시 안 함', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(
      ({ d }: { d: boolean }) => useSustainedDisconnect(d, 2500),
      { initialProps: { d: true } },
    );
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current).toBe(false);
    rerender({ d: false });
    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current).toBe(false);
  });

  it('표시 중 재연결되면 즉시 숨김', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(
      ({ d }: { d: boolean }) => useSustainedDisconnect(d, 2500),
      { initialProps: { d: true } },
    );
    act(() => { vi.advanceTimersByTime(2500); });
    expect(result.current).toBe(true);
    rerender({ d: false });
    expect(result.current).toBe(false);
  });
});
