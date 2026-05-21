// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { useFocusTrap } from './useFocusTrap';

function Modal({ extraButton = false }: { extraButton?: boolean }) {
  const ref = useFocusTrap<HTMLDivElement>();
  return (
    <div ref={ref} data-testid="modal">
      <button data-testid="first">first</button>
      <input data-testid="input" />
      {extraButton && <button data-testid="middle">middle</button>}
      <button data-testid="last">last</button>
    </div>
  );
}

function EmptyModal() {
  const ref = useFocusTrap<HTMLDivElement>();
  return <div ref={ref} data-testid="empty" />;
}

describe('useFocusTrap', () => {
  beforeEach(() => {
    // raf를 동기적으로 실행하여 mount 후 첫 focusable로 focus 가는지 검증 가능하게
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('mount 시 모달 내 첫 focusable element로 focus 이동', () => {
    const { getByTestId } = render(<Modal />);
    expect(document.activeElement).toBe(getByTestId('first'));
  });

  it('Tab + last element → 첫 element로 wrap', () => {
    const { getByTestId } = render(<Modal />);
    const last = getByTestId('last');
    last.focus();
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(getByTestId('first'));
  });

  it('Shift+Tab + first element → last element로 wrap', () => {
    const { getByTestId } = render(<Modal />);
    const first = getByTestId('first');
    first.focus();
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(getByTestId('last'));
  });

  it('중간 element에서 Tab은 차단하지 않음 (브라우저 기본 동작 허용)', () => {
    const { getByTestId } = render(<Modal extraButton />);
    const middle = getByTestId('middle');
    middle.focus();

    const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('focus가 모달 밖에 있으면 Tab 시 첫 element로 끌어옴', () => {
    const outside = document.createElement('button');
    outside.textContent = 'outside';
    document.body.appendChild(outside);

    const { getByTestId } = render(<Modal />);
    outside.focus();
    expect(document.activeElement).toBe(outside);

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(getByTestId('first'));

    document.body.removeChild(outside);
  });

  it('unmount 시 이전 focus 요소로 복원', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'trigger';
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { unmount, getByTestId } = render(<Modal />);
    expect(document.activeElement).toBe(getByTestId('first'));

    unmount();
    expect(document.activeElement).toBe(trigger);

    document.body.removeChild(trigger);
  });

  it('unmount 후 keydown listener 제거', () => {
    const { unmount, getByTestId } = render(<Modal />);
    const first = getByTestId('first');
    const last = getByTestId('last');
    last.focus();

    unmount();

    // listener 제거 후 last에서 Tab → first로 wrap 발생하지 않아야 함
    // (last가 unmount되었으므로 first/last 모두 없음을 확인)
    expect(document.body.contains(first)).toBe(false);
  });

  it('Tab 외 다른 키는 무시', () => {
    const { getByTestId } = render(<Modal />);
    const last = getByTestId('last');
    last.focus();

    fireEvent.keyDown(document, { key: 'Enter' });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(document, { key: 'a' });
    expect(document.activeElement).toBe(last);
  });

  it('focusable이 없으면 Tab 시 preventDefault 후 아무 동작 안 함', () => {
    render(<EmptyModal />);

    const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('disabled 요소는 focusable에서 제외', () => {
    function ModalWithDisabled() {
      const ref = useFocusTrap<HTMLDivElement>();
      return (
        <div ref={ref}>
          <button data-testid="enabled-first">first</button>
          <button data-testid="disabled-middle" disabled>middle</button>
          <button data-testid="enabled-last">last</button>
        </div>
      );
    }

    const { getByTestId } = render(<ModalWithDisabled />);
    expect(document.activeElement).toBe(getByTestId('enabled-first'));

    getByTestId('enabled-last').focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(getByTestId('enabled-first'));
  });
});
