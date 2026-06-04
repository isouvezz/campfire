// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { AlertDialog } from './AlertDialog';

afterEach(cleanup);

const TITLE = '이 채널은 열람 할 수 없어요.';
const MSG = '이 채널을 열람하려면, 담당 매니저님께 요청해주세요.';

describe('AlertDialog', () => {
  it('타이틀과 문구를 렌더한다', () => {
    render(<AlertDialog title={TITLE} message={MSG} onConfirm={() => {}} />);
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(screen.getByText(MSG)).toBeTruthy();
  });

  it('단일 확인 버튼만 있다(취소 없음)', () => {
    render(<AlertDialog title={TITLE} message={MSG} onConfirm={() => {}} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.textContent).toBe('확인');
  });

  it('확인 클릭 시 onConfirm 호출', () => {
    const onConfirm = vi.fn();
    render(<AlertDialog title={TITLE} message={MSG} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('Escape 키로도 onConfirm 호출(닫힘)', () => {
    const onConfirm = vi.fn();
    render(<AlertDialog title={TITLE} message={MSG} onConfirm={onConfirm} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('backdrop 클릭 시 onConfirm 호출, 다이얼로그 내부 클릭은 무시', () => {
    const onConfirm = vi.fn();
    render(<AlertDialog title={TITLE} message={MSG} onConfirm={onConfirm} />);
    // 내부(타이틀) 클릭 → stopPropagation → 호출 안 됨
    fireEvent.click(screen.getByText(TITLE));
    expect(onConfirm).not.toHaveBeenCalled();
    // backdrop(다이얼로그 role 부모) 클릭 → 호출
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
