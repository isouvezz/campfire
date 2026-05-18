// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { CameraDeviceMenu } from '../components/CameraDeviceMenu';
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

describe('CameraDeviceMenu', () => {
  beforeEach(() => {
    resetStore();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('chevron 클릭 → dropdown 노출 + enumerateDevices 호출', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'd1', kind: 'videoinput', label: '내장 카메라', groupId: '' },
      { deviceId: 'd2', kind: 'videoinput', label: 'USB 웹캠', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const { getByRole, findByText } = render(<CameraDeviceMenu />);
    fireEvent.click(getByRole('button'));

    expect(enumerateDevices).toHaveBeenCalled();
    expect(await findByText('내장 카메라')).toBeTruthy();
    expect(await findByText('USB 웹캠')).toBeTruthy();
  });

  it('audioinput 등 다른 kind는 filter out', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'd1', kind: 'videoinput', label: 'Cam', groupId: '' },
      { deviceId: 'd2', kind: 'audioinput', label: 'Mic', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const { getByRole, findByText, queryByText } = render(<CameraDeviceMenu />);
    fireEvent.click(getByRole('button'));

    expect(await findByText('Cam')).toBeTruthy();
    expect(queryByText('Mic')).toBeNull();
  });

  it('device 선택 → mediaSettings 저장 + userEnabled false→true 토글로 stream restart', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'cam-A', kind: 'videoinput', label: 'A', groupId: '' },
      { deviceId: 'cam-B', kind: 'videoinput', label: 'B', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const { getByRole, findByText } = render(<CameraDeviceMenu />);
    fireEvent.click(getByRole('button'));
    const itemB = await findByText('B');
    fireEvent.click(itemB);

    // localStorage 갱신 확인
    const raw = localStorage.getItem('campfire:media-settings:v1');
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!)).toMatchObject({ videoInputId: 'cam-B' });

    // userEnabled false → true 패턴 (즉시 false 후 setTimeout으로 true)
    expect(useCameraStore.getState().userEnabled).toBe(false);
  });
});
