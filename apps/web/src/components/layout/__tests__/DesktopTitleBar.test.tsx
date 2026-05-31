// @vitest-environment jsdom
import { afterEach, describe, it, expect } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DesktopTitleBar } from '../DesktopTitleBar';

afterEach(() => {
  cleanup();
  delete (window as unknown as { campfireDesktop?: unknown }).campfireDesktop;
  document.documentElement.classList.remove('is-desktop-shell');
});

describe('DesktopTitleBar (디스코드형 커스텀 타이틀바)', () => {
  it('브라우저(campfireDesktop 없음)에선 미렌더 + 클래스 미추가', () => {
    const { container } = render(<DesktopTitleBar />);
    expect(container.firstChild).toBeNull();
    expect(document.documentElement.classList.contains('is-desktop-shell')).toBe(false);
  });

  it('구버전 셸(customTitleBar 플래그 없음)에선 미렌더 — 역호환', () => {
    (window as unknown as { campfireDesktop?: unknown }).campfireDesktop = { isDesktop: true };
    const { container } = render(<DesktopTitleBar />);
    expect(container.firstChild).toBeNull();
    expect(document.documentElement.classList.contains('is-desktop-shell')).toBe(false);
  });

  it('커스텀 타이틀바 셸에선 드래그 스트립 렌더 + <html>.is-desktop-shell 추가', () => {
    (window as unknown as { campfireDesktop?: unknown }).campfireDesktop = {
      isDesktop: true,
      customTitleBar: true,
    };
    render(<DesktopTitleBar />);
    expect(screen.getByText('Campfire')).toBeTruthy();
    expect(document.documentElement.classList.contains('is-desktop-shell')).toBe(true);
  });
});
