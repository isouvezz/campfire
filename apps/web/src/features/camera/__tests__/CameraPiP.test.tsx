// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { CameraPiP } from '../components/CameraPiP';
import { useCameraStore } from '../store';

function resetStore() {
  useCameraStore.setState({
    localStream: null,
    localEnabled: false,
    permissionState: 'unknown',
    isInRoom: false,
  });
}

describe('CameraPiP', () => {
  beforeEach(() => {
    resetStore();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
  });

  it('localStream null → 아무 것도 렌더하지 않음', () => {
    const { container } = render(<CameraPiP />);
    expect(container.querySelector('video')).toBeNull();
  });

  it('isInRoom true → 아무 것도 렌더하지 않음 (룸 PiP가 대신 노출되므로)', () => {
    const fakeStream = {} as MediaStream;
    useCameraStore.setState({ localStream: fakeStream, isInRoom: true });
    const { container } = render(<CameraPiP />);
    expect(container.querySelector('video')).toBeNull();
  });

  it('stream 있고 isInRoom false → <video> 렌더', () => {
    const fakeStream = {} as MediaStream;
    useCameraStore.setState({ localStream: fakeStream, isInRoom: false });
    const { container } = render(<CameraPiP />);
    const video = container.querySelector('video');
    expect(video).not.toBeNull();
  });

  it('<video>는 autoPlay/muted/playsInline + srcObject가 stream', () => {
    const fakeStream = { id: 'fake-stream' } as unknown as MediaStream;
    useCameraStore.setState({ localStream: fakeStream, isInRoom: false });
    const { container } = render(<CameraPiP />);
    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video).not.toBeNull();
    expect(video.autoplay).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.playsInline).toBe(true);
    // srcObject는 직접 비교 (DOM property)
    expect(video.srcObject).toBe(fakeStream);
  });
});
