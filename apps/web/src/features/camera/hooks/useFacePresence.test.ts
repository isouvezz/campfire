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

  it('얼굴 감지 중 외부요인(소켓 재접속 등)으로 idle로 바뀌면 다시 ONLINE으로 정정', () => {
    // 회귀 방지: 소켓 self-presence 구독이 서버의 stale IDLE을 적용해도, 얼굴이 잡히는 한
    // facePresent는 그대로(true)다. currentStatus 변화에 반응해 ONLINE으로 되돌려야 한다.
    const onAction = vi.fn();
    const { rerender } = renderHook(({ status }) => useFacePresence(status, onAction), {
      initialProps: { status: 'online' },
    });
    act(() => { useCameraStore.setState({ facePresent: true }); });
    onAction.mockClear(); // online + 얼굴 → 액션 없음(정상)
    // 외부에서 currentStatus만 idle로 클로버 (facePresent는 true 유지)
    rerender({ status: 'idle' });
    expect(onAction).toHaveBeenCalledWith('ONLINE');
  });
});
