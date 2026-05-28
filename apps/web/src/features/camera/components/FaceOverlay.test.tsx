// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { FaceOverlay } from './FaceOverlay';
import type { FaceOverlayState } from '../lib/face-detect-lib';

afterEach(cleanup);

const detected: FaceOverlayState = { status: 'detected', face: { score: 0.9, box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } }, misses: 0 };
const absent: FaceOverlayState = { status: 'absent', face: null, misses: 3 };

describe('FaceOverlay variant', () => {
  it('full(기본): 감지 시 박스 + "온라인" 텍스트', () => {
    const { container } = render(<FaceOverlay state={detected} />);
    expect(screen.getByText(/온라인/)).toBeTruthy();
    expect(container.querySelector('.border-emerald-400\\/80')).toBeTruthy();
  });

  it('dot: 텍스트·박스 없이 펄스 점만', () => {
    const { container } = render(<FaceOverlay state={detected} variant="dot" />);
    expect(screen.queryByText(/온라인/)).toBeNull();
    expect(container.querySelector('.border-emerald-400\\/80')).toBeNull();
    expect(container.querySelector('.animate-ping')).toBeTruthy();
  });

  it('dot + absent: 빨강 점(텍스트 없음)', () => {
    const { container } = render(<FaceOverlay state={absent} variant="dot" />);
    expect(screen.queryByText(/자리 비움/)).toBeNull();
    expect(container.querySelector('.bg-red-500')).toBeTruthy();
  });

  it('loading: 아무것도 안 그림 (variant 무관)', () => {
    const { container } = render(<FaceOverlay state={{ status: 'loading', face: null, misses: 0 }} variant="dot" />);
    expect(container.firstChild).toBeNull();
  });
});
