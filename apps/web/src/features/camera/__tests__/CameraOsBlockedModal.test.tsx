// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { CameraOsBlockedModal } from '../components/CameraOsBlockedModal';

describe('CameraOsBlockedModal', () => {
  afterEach(() => cleanup());

  it('role=dialog로 모달 노출', () => {
    const { getByRole } = render(<CameraOsBlockedModal onClose={() => {}} />);
    expect(getByRole('dialog')).not.toBeNull();
  });

  it('macOS·Windows 안내 텍스트 포함', () => {
    const { container } = render(<CameraOsBlockedModal onClose={() => {}} />);
    expect(container.textContent).toContain('macOS');
    expect(container.textContent).toContain('Windows');
    expect(container.textContent).toContain('카메라');
  });

  it('"나중에" 버튼 클릭 → onClose 호출', () => {
    const onClose = vi.fn();
    const { getByText } = render(<CameraOsBlockedModal onClose={onClose} />);
    fireEvent.click(getByText('나중에'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('"새로고침" 버튼 존재', () => {
    const { getByText } = render(<CameraOsBlockedModal onClose={() => {}} />);
    // 동작은 location.reload — jsdom에서 mock 어려워 element 존재만 검증
    expect(getByText('새로고침')).not.toBeNull();
  });
});
