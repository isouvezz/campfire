// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { useEscClose } from './useEscClose';

function EscCloser({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return null;
}

function pressEsc() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
}

describe('useEscClose', () => {
  it('단일 모달: ESC가 onClose를 호출한다', () => {
    const onClose = vi.fn();
    render(<EscCloser onClose={onClose} />);
    pressEsc();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('중첩 모달: ESC는 최상위(나중에 마운트된) 핸들러만 호출한다', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    const { rerender } = render(
      <>
        <EscCloser onClose={outer} />
        <EscCloser onClose={inner} />
      </>,
    );
    pressEsc();
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();

    // 안쪽 모달 닫힘(언마운트) 후엔 ESC가 바깥 핸들러를 호출
    rerender(
      <>
        <EscCloser onClose={outer} />
      </>,
    );
    pressEsc();
    expect(outer).toHaveBeenCalledTimes(1);
    expect(inner).toHaveBeenCalledTimes(1); // 더 안 늘어남
  });
});
