// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { VoiceMobileBar } from './VoiceMobileBar';

vi.mock('@/lib/mobile-bridge', () => ({
  isNativeMobile: () => false,
  pushBackHandler: () => () => {},
}));

vi.mock('@/features/video/components/LecturePrejoin', () => ({
  LecturePrejoin: ({ onJoin }: { onJoin: () => void }) => (
    <button type="button" onClick={onJoin}>입장</button>
  ),
}));

// 모바일(데스크톱 아님): min-width:768px 쿼리는 매칭 안 됨.
beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((q: string) => ({
    matches: false,
    media: q, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function makeProps(overrides: Record<string, unknown> = {}) {
  return {
    channelName: '일반',
    connected: false,
    isConnecting: false,
    joinError: null,
    onJoin: vi.fn(),
    ...overrides,
  };
}

describe('VoiceMobileBar', () => {
  it('미접속 시 "화상 입장" 표시, 프리조인 시트는 닫혀 있음', () => {
    render(<VoiceMobileBar {...makeProps()} />);
    expect(screen.getByText(/화상 입장/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('미접속 시 바 클릭하면 프리조인 다이얼로그 열림', () => {
    render(<VoiceMobileBar {...makeProps()} />);
    fireEvent.click(screen.getByRole('button', { name: /화상 입장/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(dialog.getAttribute('aria-label')).toBe('화상 입장');
  });

  it('접속 시 "통화 중" 표시, 바 클릭하면 카메라 그리드 시트 열림', () => {
    render(<VoiceMobileBar {...makeProps({ connected: true })} />);
    expect(screen.getByText(/통화 중/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /통화 중/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-label')).toBe('카메라');
    expect(document.getElementById('vc-grid-slot')).toBeTruthy();
  });
});
