// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { useRef } from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { PortalPopover } from './PortalPopover';

afterEach(cleanup);

function Harness({ open, onClose = () => {} }: { open: boolean; onClose?: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button ref={ref}>trigger</button>
      <PortalPopover open={open} onClose={onClose} anchorRef={ref} panelClassName="my-panel">
        <div data-testid="content">hello</div>
      </PortalPopover>
    </div>
  );
}

describe('PortalPopover', () => {
  it('renders nothing when closed', () => {
    render(<Harness open={false} />);
    expect(screen.queryByTestId('content')).toBeNull();
  });

  it('portals the panel to document.body (escapes the overflow container)', () => {
    const { container } = render(<Harness open />);
    const content = screen.getByTestId('content');
    // 핵심 회귀 방지: 패널은 트리거의 부모(overflow 컨테이너)가 아니라 body로 빠져나가야 함
    expect(container.contains(content)).toBe(false);
    expect(document.body.contains(content)).toBe(true);
  });

  it('positions the panel with fixed (not absolute) so overflow-x-auto cannot clip it', () => {
    render(<Harness open />);
    const panel = document.querySelector('.my-panel') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.classList.contains('fixed')).toBe(true);
    expect(panel.classList.contains('absolute')).toBe(false);
  });

  it('closes on backdrop click and Escape', () => {
    const onClose = vi.fn();
    const { rerender } = render(<Harness open onClose={onClose} />);
    // backdrop = body 포털의 fixed inset-0 오버레이
    const backdrop = document.querySelector('.fixed.inset-0') as HTMLElement;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(<Harness open onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
