// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { ClassDropdown } from '../ClassDropdown';

afterEach(cleanup);

const classes = [
  { classId: 'c1', className: 'Frontend 부트캠프 7기', role: 'STUDENT' as const },
  { classId: 'c2', className: 'Backend 부트캠프 3기', role: 'INSTRUCTOR' as const },
];

describe('ClassDropdown', () => {
  it('현재 클래스명이 트리거에 표시됨', () => {
    render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={() => {}} canOpenSettings={false} />);
    expect(screen.getByRole('button', { name: /Frontend 부트캠프 7기/ })).toBeTruthy();
  });

  it('클릭 시 다른 클래스 목록 노출', () => {
    render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={() => {}} canOpenSettings={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Frontend/ }));
    expect(screen.getByText('Backend 부트캠프 3기')).toBeTruthy();
  });

  it('다른 클래스 선택 시 onSelectClass 호출', () => {
    const onSelect = vi.fn();
    render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={onSelect} onOpenSettings={() => {}} canOpenSettings={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Frontend/ }));
    fireEvent.click(screen.getByText('Backend 부트캠프 3기'));
    expect(onSelect).toHaveBeenCalledWith('c2');
  });

  it('canOpenSettings=true일 때만 ⚙ 클래스 설정 항목 노출', () => {
    const { rerender } = render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={() => {}} canOpenSettings={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Frontend/ }));
    expect(screen.queryByText('⚙ 클래스 설정')).toBeNull();
    rerender(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={() => {}} canOpenSettings />);
    expect(screen.getByText('⚙ 클래스 설정')).toBeTruthy();
  });

  it('⚙ 클래스 설정 클릭 시 onOpenSettings 호출', () => {
    const onOpen = vi.fn();
    render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={onOpen} canOpenSettings />);
    fireEvent.click(screen.getByRole('button', { name: /Frontend/ }));
    fireEvent.click(screen.getByText('⚙ 클래스 설정'));
    expect(onOpen).toHaveBeenCalled();
  });
});
