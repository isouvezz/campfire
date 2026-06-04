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

  it('dot + absent: 빨간 핑 대신 경고 아이콘(텍스트 없음)', () => {
    const { container } = render(<FaceOverlay state={absent} variant="dot" />);
    expect(screen.queryByText(/자리 비움/)).toBeNull();
    // 빨간 핑 제거 → CameraPiP/full과 동일한 amber 경고 아이콘(svg)으로 대체
    expect(container.querySelector('.bg-red-500')).toBeNull();
    expect(container.querySelector('.animate-ping')).toBeNull();
    expect(container.querySelector('svg.text-amber-400')).toBeTruthy();
  });

  it('loading: 아무것도 안 그림 (variant 무관)', () => {
    const { container } = render(<FaceOverlay state={{ status: 'loading', face: null, misses: 0 }} variant="dot" />);
    expect(container.firstChild).toBeNull();
  });

  it('박스가 컨테이너 경계를 넘으면 clamp (left+width ≤ 100%, top+height ≤ 100%)', () => {
    const overflow: FaceOverlayState = {
      status: 'detected',
      face: { score: 0.9, box: { x: 0.8, y: 0.9, w: 0.5, h: 0.4 } },
      misses: 0,
    };
    const { container } = render(<FaceOverlay state={overflow} />);
    const box = container.querySelector('.border-emerald-400\\/80') as HTMLElement;
    expect(box).toBeTruthy();
    expect(box.style.left).toBe('80%');
    expect(box.style.width).toBe('20%'); // min(0.5, 1-0.8)
    expect(box.style.top).toBe('90%');
    expect(box.style.height).toBe('10%'); // min(0.4, 1-0.9)
  });

  it('mirrored: 박스 x를 좌우반전(1-x-w) — 미러된 비디오 위 얼굴 정렬', () => {
    // box x:0.1 w:0.3 → 미러 left = 1-0.1-0.3 = 0.6 = 60% (비미러는 10%)
    const { container } = render(<FaceOverlay state={detected} mirrored />);
    const box = container.querySelector('.border-emerald-400\\/80') as HTMLElement;
    expect(box.style.left).toBe('60%');
    expect(box.style.width).toBe('30%'); // 너비는 그대로
  });

  it('mirrored=false(기본): 박스 x 그대로', () => {
    const { container } = render(<FaceOverlay state={detected} />);
    const box = container.querySelector('.border-emerald-400\\/80') as HTMLElement;
    expect(box.style.left).toBe('10%');
  });
});
