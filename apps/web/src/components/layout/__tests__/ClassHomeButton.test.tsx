// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { ClassHomeButton } from '../ClassHomeButton';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ClassHomeButton (사이드바 우측 집 버튼)', () => {
  it('loaded + URL 있으면 버튼 렌더', () => {
    render(<ClassHomeButton url="https://likelion.net" loaded />);
    expect(screen.getByRole('button', { name: '클래스 홈페이지 열기' })).toBeTruthy();
  });

  it('클릭 시 새 창으로 URL 오픈', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<ClassHomeButton url="https://likelion.net" loaded />);
    fireEvent.click(screen.getByRole('button', { name: '클래스 홈페이지 열기' }));
    expect(open).toHaveBeenCalledWith('https://likelion.net', '_blank', 'noopener,noreferrer');
  });

  it('URL 없으면 미렌더(null)', () => {
    const { container } = render(<ClassHomeButton url={null} loaded />);
    expect(container.firstChild).toBeNull();
  });

  it('loaded 전이면 URL 있어도 미렌더', () => {
    const { container } = render(<ClassHomeButton url="https://likelion.net" loaded={false} />);
    expect(container.firstChild).toBeNull();
  });
});
