// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { useCameraStore } from '../../store';
import { CameraPromptModal } from '../CameraPromptModal';

describe('CameraPromptModal', () => {
  afterEach(() => cleanup());
  beforeEach(() => {
    useCameraStore.setState({ pendingCaptureModal: { jobId: 'cap-1', classId: 'c-1' }, monitoringEnabled: true });
    vi.restoreAllMocks();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true } as Response)));
  });

  it('pendingCaptureModal 있으면 두 버튼 렌더', () => {
    const { getByText } = render(<CameraPromptModal />);
    expect(getByText('카메라 켜기')).toBeTruthy();
    expect(getByText('넘어가기')).toBeTruthy();
  });
  it('카메라 켜기 → camera-enable-request dispatch + 모달 닫힘', () => {
    const spy = vi.fn();
    window.addEventListener('camera-enable-request', spy);
    const { getByText } = render(<CameraPromptModal />);
    fireEvent.click(getByText('카메라 켜기'));
    expect(spy).toHaveBeenCalled();
    expect(useCameraStore.getState().pendingCaptureModal).toBeNull();
    window.removeEventListener('camera-enable-request', spy);
  });
  it('넘어가기 → 스킵 POST + 모달 닫힘', () => {
    const { getByText } = render(<CameraPromptModal />);
    fireEvent.click(getByText('넘어가기'));
    expect(fetch).toHaveBeenCalledWith('/api/v1/camera-captures/skip', expect.objectContaining({ method: 'POST' }));
    expect(useCameraStore.getState().pendingCaptureModal).toBeNull();
  });
  it('pendingCaptureModal 없으면 아무것도 렌더 안 함', () => {
    useCameraStore.setState({ pendingCaptureModal: null });
    const { container } = render(<CameraPromptModal />);
    expect(container.firstChild).toBeNull();
  });
  it('monitoringEnabled=false면 pending이 set돼 있어도 미렌더', () => {
    useCameraStore.setState({ pendingCaptureModal: { jobId: 'cap-1', classId: 'c-1' }, monitoringEnabled: false });
    const { container } = render(<CameraPromptModal />);
    expect(container.firstChild).toBeNull();
  });
});
