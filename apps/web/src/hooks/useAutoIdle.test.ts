// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutoIdle } from './useAutoIdle';

describe('useAutoIdle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('5분 무활동 시 onIdle 호출', () => {
    const onIdle = vi.fn();
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive }));

    act(() => {
      vi.advanceTimersByTime(5 * 60 * 1000 + 100);
    });
    expect(onIdle).toHaveBeenCalledOnce();
    expect(onActive).not.toHaveBeenCalled();
  });

  it('5분 내 활동 발생하면 onIdle 호출 안 함', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive: vi.fn() }));

    act(() => {
      vi.advanceTimersByTime(4 * 60 * 1000);
      window.dispatchEvent(new MouseEvent('mousemove'));
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('IDLE 상태에서 활동 발생 시 onActive 호출', () => {
    const onIdle = vi.fn();
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'idle', onIdle, onActive }));

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    });
    expect(onActive).toHaveBeenCalledOnce();
  });

  it('throttle: 1초 내 여러 mousemove → onActive 1회', () => {
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'idle', onIdle: vi.fn(), onActive }));

    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove'));
      vi.advanceTimersByTime(100);
      window.dispatchEvent(new MouseEvent('mousemove'));
      vi.advanceTimersByTime(100);
      window.dispatchEvent(new MouseEvent('mousemove'));
    });
    expect(onActive).toHaveBeenCalledOnce();
  });

  it('DND 상태면 onIdle 호출 안 함', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'dnd', onIdle, onActive: vi.fn() }));

    act(() => {
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('INVISIBLE 상태면 onIdle 호출 안 함', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'invisible', onIdle, onActive: vi.fn() }));

    act(() => {
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('visibilitychange hidden → 5분 후 onIdle 호출', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive: vi.fn() }));

    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(5 * 60 * 1000 + 100);
    });
    expect(onIdle).toHaveBeenCalledOnce();
  });

  it('visibilitychange visible 시 lastActivityAt 갱신', () => {
    const onIdle = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive: vi.fn() }));

    act(() => {
      vi.advanceTimersByTime(4 * 60 * 1000);
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(4 * 60 * 1000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });
});

describe('useAutoIdle paused', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('paused=true면 5분 무활동이어도 onIdle 미호출', () => {
    const onIdle = vi.fn();
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive, paused: true }));
    act(() => { vi.advanceTimersByTime(6 * 60 * 1000); });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('paused=true면 idle 상태에서 활동해도 onActive 미호출', () => {
    const onIdle = vi.fn();
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'idle', onIdle, onActive, paused: true }));
    act(() => { window.dispatchEvent(new Event('mousemove')); vi.advanceTimersByTime(2000); });
    expect(onActive).not.toHaveBeenCalled();
  });

  // 회귀: 강의 자리비움 깜빡임. 얼굴 감지(paused)로 입력 없이 오래 머문 뒤 facePresent가
  // 찰나 null로 깜빡여 paused가 풀리는 순간, stale 활동시각 때문에 즉시 자리비움으로
  // 떨어지던 버그. paused 동안을 "활동"으로 간주해 활동시각을 갱신하면 막을 수 있다.
  it('paused로 오래(>5분) 머문 뒤 unpause되어도 즉시 onIdle 미호출', () => {
    const onIdle = vi.fn();
    const { rerender } = renderHook(
      ({ paused }) => useAutoIdle({ currentStatus: 'online', onIdle, onActive: vi.fn(), paused }),
      { initialProps: { paused: true } },
    );
    // 얼굴 감지로 paused 상태, 입력 없이 6분 경과 (활동시각이 stale해짐)
    act(() => { vi.advanceTimersByTime(6 * 60 * 1000); });
    expect(onIdle).not.toHaveBeenCalled();
    // facePresent가 찰나 null로 깜빡 → paused=false
    rerender({ paused: false });
    // 한 인터벌 tick(30s) 경과 — 버그라면 즉시 idle 발화
    act(() => { vi.advanceTimersByTime(30 * 1000); });
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('unpause 후 진짜 5분 무활동이면 onIdle 호출 (활동기반 폴백 유지)', () => {
    const onIdle = vi.fn();
    const { rerender } = renderHook(
      ({ paused }) => useAutoIdle({ currentStatus: 'online', onIdle, onActive: vi.fn(), paused }),
      { initialProps: { paused: true } },
    );
    act(() => { vi.advanceTimersByTime(6 * 60 * 1000); });
    rerender({ paused: false });
    // 카메라가 실제로 꺼진 뒤(unpause) 5분 무활동은 여전히 자리비움으로 떨어져야 함
    act(() => { vi.advanceTimersByTime(5 * 60 * 1000 + 100); });
    expect(onIdle).toHaveBeenCalled();
  });
});
