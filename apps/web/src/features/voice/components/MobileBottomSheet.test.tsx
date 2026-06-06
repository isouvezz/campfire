// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MobileBottomSheet } from './MobileBottomSheet';

vi.mock('@/lib/mobile-bridge', () => ({
  isNativeMobile: () => false,
  pushBackHandler: () => () => {},
}));

afterEach(cleanup);

describe('MobileBottomSheet', () => {
  it('open=false면 아무것도 렌더하지 않음', () => {
    render(
      <MobileBottomSheet open={false} onClose={vi.fn()} title="제목">
        <div>내용</div>
      </MobileBottomSheet>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('내용')).toBeNull();
  });

  it('open=true면 다이얼로그·타이틀·children 렌더', () => {
    render(
      <MobileBottomSheet open onClose={vi.fn()} title="제목">
        <div>내용</div>
      </MobileBottomSheet>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(dialog.getAttribute('aria-label')).toBe('제목');
    expect(screen.getByText('내용')).toBeTruthy();
  });

  it('닫기 버튼 클릭 시 onClose 호출', () => {
    const onClose = vi.fn();
    render(
      <MobileBottomSheet open onClose={onClose} title="제목">
        <div>내용</div>
      </MobileBottomSheet>,
    );
    fireEvent.click(screen.getByLabelText('닫기'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('Escape 키 시 onClose 호출', () => {
    const onClose = vi.fn();
    render(
      <MobileBottomSheet open onClose={onClose} title="제목">
        <div>내용</div>
      </MobileBottomSheet>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('열려 있는 동안 body overflow=hidden, 언마운트 시 복원', () => {
    const { unmount } = render(
      <MobileBottomSheet open onClose={vi.fn()} title="제목">
        <div>내용</div>
      </MobileBottomSheet>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).not.toBe('hidden');
  });
});
