// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { CameraToggleButton } from '../components/CameraToggleButton';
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

describe('CameraToggleButton', () => {
  beforeEach(() => resetStore());
  afterEach(() => cleanup());

  it('default (userEnabled=true) 클릭 → setUserEnabled(false) 호출', () => {
    const { getByLabelText } = render(<CameraToggleButton />);
    fireEvent.click(getByLabelText('카메라 끄기'));
    expect(useCameraStore.getState().userEnabled).toBe(false);
  });

  it('userEnabled=false 상태 클릭 → setUserEnabled(true) 호출', () => {
    useCameraStore.setState({ userEnabled: false });
    const { getByLabelText } = render(<CameraToggleButton />);
    fireEvent.click(getByLabelText('카메라 켜기'));
    expect(useCameraStore.getState().userEnabled).toBe(true);
  });

  it('permissionState=denied → 클릭 시 OS 차단 모달 노출 (userEnabled 변경 X)', () => {
    useCameraStore.setState({ permissionState: 'denied', userEnabled: true });
    const { getByLabelText, queryByRole } = render(<CameraToggleButton />);

    expect(queryByRole('dialog')).toBeNull();

    fireEvent.click(getByLabelText(/차단/));

    expect(queryByRole('dialog')).not.toBeNull();
    expect(useCameraStore.getState().userEnabled).toBe(true);
  });

  it('상태 변화에 따라 toggle button의 aria-label이 변함', () => {
    const { container, rerender } = render(<CameraToggleButton />);
    // 첫 번째 버튼이 toggle (DeviceMenu chevron은 두 번째)
    const findToggleLabel = () => container.querySelector('button')?.getAttribute('aria-label') ?? '';

    expect(findToggleLabel()).toContain('끄기');

    useCameraStore.setState({ userEnabled: false });
    rerender(<CameraToggleButton />);
    expect(findToggleLabel()).toContain('켜기');

    useCameraStore.setState({ permissionState: 'denied', userEnabled: true });
    rerender(<CameraToggleButton />);
    expect(findToggleLabel()).toContain('차단');
  });
});
