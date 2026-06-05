// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { CreateCategoryModal } from './CreateCategoryModal';

afterEach(cleanup);

const base = { isOpen: true, onClose: vi.fn(), onCreate: vi.fn() };

describe('CreateCategoryModal', () => {
  it('isOpen=false면 렌더 안 함', () => {
    render(<CreateCategoryModal {...base} isOpen={false} />);
    expect(screen.queryByText('카테고리 만들기')).not.toBeInTheDocument();
  });

  it('이름 입력 후 만들기 클릭 시 onCreate(name) 호출', () => {
    const onCreate = vi.fn();
    render(<CreateCategoryModal {...base} onCreate={onCreate} />);
    fireEvent.change(screen.getByLabelText('카테고리 이름'), { target: { value: ' 스터디 ' } });
    fireEvent.click(screen.getByRole('button', { name: '만들기' }));
    expect(onCreate).toHaveBeenCalledWith('스터디'); // trim 적용
  });

  it('Enter 키로도 제출', () => {
    const onCreate = vi.fn();
    render(<CreateCategoryModal {...base} onCreate={onCreate} />);
    const input = screen.getByLabelText('카테고리 이름');
    fireEvent.change(input, { target: { value: '공지' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCreate).toHaveBeenCalledWith('공지');
  });

  it('빈 이름이면 만들기 비활성 + onCreate 미호출', () => {
    const onCreate = vi.fn();
    render(<CreateCategoryModal {...base} onCreate={onCreate} />);
    const btn = screen.getByRole('button', { name: '만들기' });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('isPending이면 비활성 + "만드는 중…" 라벨', () => {
    render(<CreateCategoryModal {...base} isPending />);
    const btn = screen.getByRole('button', { name: '만드는 중…' });
    expect(btn).toBeDisabled();
  });
});
