// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { ConfirmDialog } from './ConfirmDialog';

afterEach(cleanup);

describe('ConfirmDialog', () => {
  it('메시지를 렌더한다', () => {
    render(<ConfirmDialog message="강의에서 나가시겠습니까?" onConfirm={() => {}} onCancel={() => {}} />);
    expect(screen.getByText('강의에서 나가시겠습니까?')).toBeTruthy();
  });

  it('confirm 버튼 클릭 시 onConfirm 호출', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog message="확인?" confirmLabel="나가기" onConfirm={onConfirm} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cancel 버튼 클릭 시 onCancel 호출', () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog message="확인?" onConfirm={() => {}} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('Escape 키로 onCancel 호출', () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog message="확인?" onConfirm={() => {}} onCancel={onCancel} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('confirmLabel 미지정 시 기본값 "확인"', () => {
    render(<ConfirmDialog message="확인?" onConfirm={() => {}} onCancel={() => {}} />);
    expect(screen.getByRole('button', { name: '확인' })).toBeTruthy();
  });

  it('confirmLabel 지정 시 해당 라벨 렌더', () => {
    render(<ConfirmDialog message="확인?" confirmLabel="나가기" onConfirm={() => {}} onCancel={() => {}} />);
    expect(screen.getByRole('button', { name: '나가기' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '확인' })).toBeNull();
  });
});
