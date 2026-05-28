// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useFacePresence } from './useFacePresence';
import { useCameraStore } from '../store';
import { FACE_AWAY_MS } from '../lib/face-presence';

beforeEach(() => {
  vi.useFakeTimers();
  useCameraStore.setState({ facePresent: null });
});
afterEach(() => {
  vi.useRealTimers();
  useCameraStore.setState({ facePresent: null });
});

describe('useFacePresence', () => {
  it('얼굴 감지(idle 상태) → ONLINE 즉시', () => {
    const onAction = vi.fn();
    renderHook(() => useFacePresence('idle', onAction));
    act(() => { useCameraStore.setState({ facePresent: true }); });
    expect(onAction).toHaveBeenCalledWith('ONLINE');
  });

  it('얼굴 미감지 1분 지속 → IDLE (그 전엔 아님)', () => {
    const onAction = vi.fn();
    renderHook(() => useFacePresence('online', onAction));
    act(() => { useCameraStore.setState({ facePresent: false }); });
    act(() => { vi.advanceTimersByTime(FACE_AWAY_MS - 1000); });
    expect(onAction).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onAction).toHaveBeenCalledWith('IDLE');
  });

  it('1분 전 얼굴 재감지 → 타이머 취소(IDLE 안 됨)', () => {
    const onAction = vi.fn();
    renderHook(() => useFacePresence('online', onAction));
    act(() => { useCameraStore.setState({ facePresent: false }); });
    act(() => { vi.advanceTimersByTime(FACE_AWAY_MS / 2); });
    act(() => { useCameraStore.setState({ facePresent: true }); });
    act(() => { vi.advanceTimersByTime(FACE_AWAY_MS); });
    expect(onAction).not.toHaveBeenCalledWith('IDLE');
  });

  it('facePresent null → 무동작(활동 기반에 위임)', () => {
    const onAction = vi.fn();
    renderHook(() => useFacePresence('online', onAction));
    act(() => { useCameraStore.setState({ facePresent: null }); });
    act(() => { vi.advanceTimersByTime(FACE_AWAY_MS * 2); });
    expect(onAction).not.toHaveBeenCalled();
  });
});
