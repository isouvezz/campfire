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

  it('이미지 없으면 기본 likelion 로고 렌더', () => {
    render(<Logo image={null} className="내 클래스" loaded />);
    const img = screen.getByRole('img');
    expect(img.getAttribute('src')).toBe('/likelion_kor_logo_renew.svg');
    expect(img.getAttribute('alt')).toBe('멋쟁이사자처럼 로고');
  });

  it('loaded 전이면 클래스 이미지 대신 기본 likelion 로고 렌더(깜빡임 방지)', () => {
    render(<Logo image="https://cdn/x.png" loaded={false} />);
    const img = screen.getByRole('img');
    expect(img.getAttribute('src')).toBe('/likelion_kor_logo_renew.svg');
  });
});
