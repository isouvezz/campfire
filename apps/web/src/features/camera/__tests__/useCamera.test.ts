// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useCamera } from '../hooks/useCamera';
import { useCameraStore } from '../store';
import { saveMediaSettings } from '@/lib/media-settings';

function makeStream(stopFn: () => void = vi.fn()): MediaStream {
  return { getTracks: () => [{ stop: stopFn }] } as unknown as MediaStream;
}

function resetStore() {
  useCameraStore.setState({
    localStream: null,
    localEnabled: false,
    permissionState: 'unknown',
    isInRoom: false,
    userEnabled: true,
    monitoringEnabled: true,
  });
}

describe('useCamera', () => {
  beforeEach(() => {
    resetStore();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('mount 시 getUserMedia 호출, 성공 시 store.localStream + permission granted', async () => {
    const stream = makeStream();
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    // microtask flush
    await act(async () => { await Promise.resolve(); });

    expect(getUserMedia).toHaveBeenCalled();
    expect(useCameraStore.getState().localStream).toBe(stream);
    expect(useCameraStore.getState().permissionState).toBe('granted');
  });

  it('NotAllowedError → permissionState denied, localStream null', async () => {
    const err = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const getUserMedia = vi.fn().mockRejectedValue(err);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    expect(useCameraStore.getState().permissionState).toBe('denied');
    expect(useCameraStore.getState().localStream).toBeNull();
  });

  it('알 수 없는 에러 → permissionState prompt (재시도 여지 명시)', async () => {
    const err = Object.assign(new Error('hw missing'), { name: 'NotFoundError' });
    const getUserMedia = vi.fn().mockRejectedValue(err);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    expect(useCameraStore.getState().permissionState).toBe('prompt');
  });

  it('isInRoom true → 기존 stream tracks stop + localStream null', async () => {
    const trackStop = vi.fn();
    const stream = makeStream(trackStop);
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    act(() => useCameraStore.getState().setIsInRoom(true));

    expect(trackStop).toHaveBeenCalled();
    expect(useCameraStore.getState().localStream).toBeNull();
  });

  it('isInRoom false 복귀 → getUserMedia 재호출', async () => {
    const stream1 = makeStream();
    const stream2 = makeStream();
    const getUserMedia = vi.fn()
      .mockResolvedValueOnce(stream1)
      .mockResolvedValueOnce(stream2);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    act(() => useCameraStore.getState().setIsInRoom(true));
    act(() => useCameraStore.getState().setIsInRoom(false));
    // T6 delay (200ms) 후 startCamera 호출됨
    await act(async () => { await new Promise((r) => setTimeout(r, 250)); });

    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it('userEnabled false 상태로 mount → getUserMedia 호출 안 함 (사용자가 명시적 OFF)', async () => {
    const getUserMedia = vi.fn();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    useCameraStore.setState({ userEnabled: false });
    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(useCameraStore.getState().localStream).toBeNull();
  });

  it('userEnabled true → false 전환 시 stream stop', async () => {
    const trackStop = vi.fn();
    const stream = makeStream(trackStop);
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    act(() => useCameraStore.getState().setUserEnabled(false));

    expect(trackStop).toHaveBeenCalled();
    expect(useCameraStore.getState().localStream).toBeNull();
  });

  it('userEnabled false → true (룸 밖) 전환 시 getUserMedia 재호출 (즉시 — delay 없음)', async () => {
    const stream1 = makeStream();
    const stream2 = makeStream();
    const getUserMedia = vi.fn()
      .mockResolvedValueOnce(stream1)
      .mockResolvedValueOnce(stream2);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    act(() => useCameraStore.getState().setUserEnabled(false));
    act(() => useCameraStore.getState().setUserEnabled(true));
    await act(async () => { await Promise.resolve(); });

    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it('T6: isInRoom false 복귀 시 짧은 delay 후 startCamera (LiveKit cleanup 시간 확보)', async () => {
    vi.useFakeTimers();
    const stream1 = makeStream();
    const stream2 = makeStream();
    const getUserMedia = vi.fn()
      .mockResolvedValueOnce(stream1)
      .mockResolvedValueOnce(stream2);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    act(() => useCameraStore.getState().setIsInRoom(true));
    act(() => useCameraStore.getState().setIsInRoom(false));

    // delay 안 지나면 아직 호출 안 됨 (LiveKit cleanup 여유)
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(getUserMedia).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('videoInputId 지정 시 getUserMedia에 deviceId exact 전달 (ideal은 전환 안 됨)', async () => {
    saveMediaSettings({ videoInputId: 'cam-X' });
    const stream = makeStream();
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    expect(getUserMedia).toHaveBeenCalledWith({ video: { deviceId: { exact: 'cam-X' } } });
  });

  it('지정 카메라가 사라지면(OverconstrainedError) 기본 카메라로 폴백', async () => {
    saveMediaSettings({ videoInputId: 'gone' });
    const err = Object.assign(new Error('over'), { name: 'OverconstrainedError' });
    const stream = makeStream();
    const getUserMedia = vi.fn().mockRejectedValueOnce(err).mockResolvedValueOnce(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    renderHook(() => useCamera());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    expect(getUserMedia).toHaveBeenNthCalledWith(1, { video: { deviceId: { exact: 'gone' } } });
    expect(getUserMedia).toHaveBeenNthCalledWith(2, { video: { facingMode: 'user' } });
    expect(useCameraStore.getState().localStream).toBe(stream);
    expect(useCameraStore.getState().permissionState).toBe('granted');
  });

  it('monitoringEnabled=false면 마운트 시 자동 getUserMedia 안 함', async () => {
    const getUserMedia = vi.fn().mockResolvedValue(makeStream());
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    useCameraStore.setState({ monitoringEnabled: false });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('monitoringEnabled=false라도 사용자가 수동 토글하면 시작', async () => {
    const getUserMedia = vi.fn().mockResolvedValue(makeStream());
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    useCameraStore.setState({ monitoringEnabled: false, userEnabled: false });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });
    expect(getUserMedia).not.toHaveBeenCalled();

    act(() => useCameraStore.getState().setUserEnabled(true));
    await act(async () => { await Promise.resolve(); });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('unmount 시 stream cleanup', async () => {
    const trackStop = vi.fn();
    const stream = makeStream(trackStop);
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    const { unmount } = renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    unmount();
    expect(trackStop).toHaveBeenCalled();
    expect(useCameraStore.getState().localStream).toBeNull();
  });
});
