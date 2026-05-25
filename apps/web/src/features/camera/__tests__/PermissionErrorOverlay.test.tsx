// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PermissionErrorOverlay } from '../components/PermissionErrorOverlay';

describe('PermissionErrorOverlay', () => {
  afterEach(() => cleanup());

  it('error 메시지 표시', () => {
    const { container } = render(
      <PermissionErrorOverlay error="카메라 사용 불가" onClose={() => {}} />,
    );
    expect(container.textContent).toContain('카메라 사용 불가');
  });

  it('자물쇠 아이콘 안내 텍스트 포함', () => {
    const { container } = render(
      <PermissionErrorOverlay error="x" onClose={() => {}} />,
    );
    expect(container.textContent).toContain('자물쇠');
    expect(container.textContent).toContain('권한');
  });

  it('"확인" 버튼 클릭 → onClose 호출', () => {
    const onClose = vi.fn();
    const { getByText } = render(
      <PermissionErrorOverlay error="x" onClose={onClose} />,
    );
    fireEvent.click(getByText('확인'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('룸 내부 overlay이므로 absolute positioned (fixed 아님)', () => {
    const { container } = render(
      <PermissionErrorOverlay error="x" onClose={() => {}} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('absolute');
    expect(root.className).not.toContain('fixed');
  });

  it('role="dialog" aria-modal="true" + aria-label 포함', () => {
    const { container } = render(
      <PermissionErrorOverlay error="x" onClose={() => {}} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('role')).toBe('dialog');
    expect(root.getAttribute('aria-modal')).toBe('true');
    expect(root.getAttribute('aria-label')).toBeTruthy();
  });

  it('Escape 키 → onClose 호출', () => {
    const onClose = vi.fn();
    render(<PermissionErrorOverlay error="x" onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
