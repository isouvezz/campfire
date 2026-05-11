// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { LogoRenderer } from './LogoRenderer';

describe('LogoRenderer', () => {
  it('text 모드면 h1 텍스트 렌더', () => {
    const { getByText } = render(<LogoRenderer branding={{ mode: 'text', text: '내반', image: null }} />);
    expect(getByText('내반')).toBeTruthy();
  });

  it('image 모드면 img 렌더', () => {
    const { container } = render(
      <LogoRenderer branding={{ mode: 'image', text: 'alt-x', image: 'https://x/a.png' }} />,
    );
    const img = container.querySelector('img');
    expect(img).toBeTruthy();
    expect(img?.getAttribute('src')).toBe('https://x/a.png');
    expect(img?.getAttribute('alt')).toBe('alt-x');
  });

  it('이미지 로드 실패 시 텍스트 fallback', () => {
    const { container, getByText } = render(
      <LogoRenderer branding={{ mode: 'image', text: 'alt-x', image: 'https://x/a.png' }} />,
    );
    const img = container.querySelector('img');
    fireEvent.error(img!);
    expect(getByText('alt-x')).toBeTruthy();
  });
});
