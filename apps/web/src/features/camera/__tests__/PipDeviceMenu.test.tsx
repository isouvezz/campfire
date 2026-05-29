// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PipDeviceMenu } from '../components/PipDeviceMenu';
import { useCameraStore } from '../store';

function resetStore() {
  useCameraStore.setState({
    localStream: null,
    localEnabled: false,
    permissionState: 'unknown',
    isInRoom: false,
    userEnabled: true,
  });
}

describe('PipDeviceMenu', () => {
  beforeEach(() => {
    resetStore();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('열면 카메라·마이크 목록을 렌더', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'cam1', kind: 'videoinput', label: '내장 카메라', groupId: '' },
      { deviceId: 'mic1', kind: 'audioinput', label: '내장 마이크', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));

    expect(enumerateDevices).toHaveBeenCalled();
    expect(await findByText('내장 카메라')).toBeTruthy();
    expect(await findByText('내장 마이크')).toBeTruthy();
  });

  it('카메라 선택 → videoInputId 저장 + stream 없으면 userEnabled 즉시 true', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'cam-A', kind: 'videoinput', label: 'A', groupId: '' },
      { deviceId: 'cam-B', kind: 'videoinput', label: 'B', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));
    fireEvent.click(await findByText('B'));

    const raw = localStorage.getItem('campfire:media-settings:v1');
    expect(JSON.parse(raw!)).toMatchObject({ videoInputId: 'cam-B' });
    expect(useCameraStore.getState().userEnabled).toBe(true);
  });

  it('카메라 선택 + localStream 있음 → userEnabled false, ended 후 true', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'cam-A', kind: 'videoinput', label: 'A', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const captured: { handler: (() => void) | null } = { handler: null };
    const mockTrack = {
      addEventListener: (_e: string, h: () => void) => { captured.handler = h; },
      stop: vi.fn(),
    };
    const mockStream = { getTracks: () => [mockTrack] } as unknown as MediaStream;
    useCameraStore.setState({ localStream: mockStream });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));
    fireEvent.click(await findByText('A'));

    expect(useCameraStore.getState().userEnabled).toBe(false);
    expect(captured.handler).not.toBeNull();
    captured.handler!();
    expect(useCameraStore.getState().userEnabled).toBe(true);
  });

  it('마이크 선택 → audioInputId 저장', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'mic-1', kind: 'audioinput', label: '마이크 1', groupId: '' },
      { deviceId: 'mic-2', kind: 'audioinput', label: '마이크 2', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));
    fireEvent.click(await findByText('마이크 2'));

    const raw = localStorage.getItem('campfire:media-settings:v1');
    expect(JSON.parse(raw!)).toMatchObject({ audioInputId: 'mic-2' });
  });

  it('마이크 라벨이 비면 권한 1회 요청 후 트랙 정지·재조회', async () => {
    const enumerateDevices = vi.fn()
      .mockResolvedValueOnce([
        { deviceId: 'mic-1', kind: 'audioinput', label: '', groupId: '' },
      ])
      .mockResolvedValueOnce([
        { deviceId: 'mic-1', kind: 'audioinput', label: '실제 마이크', groupId: '' },
      ]);
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices, getUserMedia } });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));

    expect(await findByText('실제 마이크')).toBeTruthy();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(stop).toHaveBeenCalled();
    expect(enumerateDevices).toHaveBeenCalledTimes(2);
  });

  it('권한 전이라 마이크 deviceId가 비어도 권한 요청 후 마이크 표시', async () => {
    // 마이크 권한 전 Chrome은 audioinput의 deviceId/label을 빈 문자열로 마스킹한다.
    // 이때도 권한을 요청해 실제 목록을 드러내야 한다.
    const enumerateDevices = vi.fn()
      .mockResolvedValueOnce([
        { deviceId: 'cam1', kind: 'videoinput', label: '내장 카메라', groupId: '' },
        { deviceId: '', kind: 'audioinput', label: '', groupId: 'g1' },
        { deviceId: '', kind: 'audioinput', label: '', groupId: 'g2' },
      ])
      .mockResolvedValueOnce([
        { deviceId: 'cam1', kind: 'videoinput', label: '내장 카메라', groupId: '' },
        { deviceId: 'mic-1', kind: 'audioinput', label: '마이크 A', groupId: 'g1' },
        { deviceId: 'mic-2', kind: 'audioinput', label: '마이크 B', groupId: 'g2' },
      ]);
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices, getUserMedia } });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));

    expect(await findByText('마이크 A')).toBeTruthy();
    expect(await findByText('마이크 B')).toBeTruthy();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(enumerateDevices).toHaveBeenCalledTimes(2);
  });
});
