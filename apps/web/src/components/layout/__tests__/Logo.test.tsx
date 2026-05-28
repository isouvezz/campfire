// @vitest-environment jsdom
import { afterEach, describe, it, expect } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Logo } from '../Logo';

afterEach(cleanup);

describe('Logo (사이드바 좌측 클래스 로고)', () => {
  it('loaded + 이미지 있으면 <img> 렌더', () => {
    render(<Logo image="https://cdn/x.png" className="내 클래스" loaded />);
    const img = screen.getByRole('img');
    expect(img.getAttribute('src')).toBe('https://cdn/x.png');
    expect(img.getAttribute('alt')).toBe('내 클래스 로고');
  });

  it('이미지 없으면 미렌더(null)', () => {
    const { container } = render(<Logo image={null} className="내 클래스" loaded />);
    expect(container.firstChild).toBeNull();
  });

  it('loaded 전이면 이미지 있어도 미렌더', () => {
    const { container } = render(<Logo image="https://cdn/x.png" loaded={false} />);
    expect(container.firstChild).toBeNull();
  });
});
