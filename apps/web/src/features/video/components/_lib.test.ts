import { describe, expect, it } from 'vitest';
import {
  clampPipPosition,
  exceedsDragThreshold,
  getPipDefaultPosition,
  handRaisedAt,
  isHandRaised,
  PIP_DRAG_THRESHOLD,
  PIP_VIEWPORT_MARGIN,
} from './_lib';

describe('isHandRaised', () => {
  it('undefined / 빈 문자열 / "false" → 손 안 든 상태', () => {
    expect(isHandRaised(undefined)).toBe(false);
    expect(isHandRaised('')).toBe(false);
    expect(isHandRaised('false')).toBe(false);
  });

  it('"true" 리터럴은 손 든 상태로 인정', () => {
    expect(isHandRaised('true')).toBe(true);
  });

  it('timestamp string 같은 임의의 truthy string은 손 든 상태', () => {
    expect(isHandRaised('1716000000000')).toBe(true);
    expect(isHandRaised('0')).toBe(true); // string '0'도 truthy
  });

  it('"False"/"FALSE" 등 대소문자 다른 값은 명시적으로 false 아님 (case-sensitive)', () => {
    // attribute는 client가 보낸 그대로라 'False' literal이 들어오면 손 든 상태로 본다
    // — 클라이언트 표준은 lowercase 'false'이고, 그 외는 broken client → 보수적으로 hand up.
    expect(isHandRaised('False')).toBe(true);
    expect(isHandRaised('FALSE')).toBe(true);
  });
});

describe('handRaisedAt', () => {
  it('손 안 든 상태는 +Infinity (정렬 시 가장 뒤)', () => {
    expect(handRaisedAt(undefined)).toBe(Number.POSITIVE_INFINITY);
    expect(handRaisedAt('')).toBe(Number.POSITIVE_INFINITY);
    expect(handRaisedAt('false')).toBe(Number.POSITIVE_INFINITY);
  });

  it('정상 timestamp는 그대로 반환', () => {
    expect(handRaisedAt('1716000000000')).toBe(1716000000000);
    expect(handRaisedAt('0')).toBe(0);
  });

  it('"true" 같은 비-숫자 truthy 문자열은 0 (legacy client safeguard — 가장 먼저 처리)', () => {
    expect(handRaisedAt('true')).toBe(0);
    expect(handRaisedAt('handraised')).toBe(0);
  });

  it('정렬 시 손 든 사람 → 손 안 든 사람 순 + 손 든 사람 내에서는 오래된 순', () => {
    const values: (string | undefined)[] = ['1000', undefined, '2000', '0', undefined, 'true'];
    const sorted = [...values].sort((a, b) => handRaisedAt(a) - handRaisedAt(b));
    // 'true'(=0)와 '0'(=0)이 가장 앞, 그 다음 1000, 2000, 마지막 두 undefined
    expect(sorted.slice(0, 2).every((v) => handRaisedAt(v) === 0)).toBe(true);
    expect(sorted[2]).toBe('1000');
    expect(sorted[3]).toBe('2000');
    expect(sorted.slice(4).every((v) => v === undefined)).toBe(true);
  });
});

describe('clampPipPosition', () => {
  const viewport = { width: 1920, height: 1080 };

  it('viewport 안 좌표는 그대로', () => {
    expect(clampPipPosition({ x: 500, y: 300 }, 320, 180, viewport)).toEqual({ x: 500, y: 300 });
  });

  it('우측/하단 경계를 넘으면 viewport - element - margin으로 보정', () => {
    expect(clampPipPosition({ x: 5000, y: 5000 }, 320, 180, viewport)).toEqual({
      x: 1920 - 320 - PIP_VIEWPORT_MARGIN,
      y: 1080 - 180 - PIP_VIEWPORT_MARGIN,
    });
  });

  it('좌측/상단 경계를 넘으면 margin으로 보정 (음수 좌표 방지)', () => {
    expect(clampPipPosition({ x: -100, y: -50 }, 320, 180, viewport)).toEqual({
      x: PIP_VIEWPORT_MARGIN,
      y: PIP_VIEWPORT_MARGIN,
    });
  });

  it('element가 viewport보다 크면 좌상단을 margin에 고정 (Math.max가 우선)', () => {
    // narrow viewport 200x150에 PiP 320x180이 들어가야 할 때
    // — Math.min(200-320-8, 50)=-128, Math.max(8, -128)=8
    expect(clampPipPosition({ x: 50, y: 30 }, 320, 180, { width: 200, height: 150 })).toEqual({
      x: PIP_VIEWPORT_MARGIN,
      y: PIP_VIEWPORT_MARGIN,
    });
  });

  it('custom margin override', () => {
    expect(clampPipPosition({ x: -100, y: -100 }, 320, 180, viewport, 32)).toEqual({ x: 32, y: 32 });
  });

  it('정확히 boundary 값(viewport - element - margin)은 그대로 통과', () => {
    const x = 1920 - 320 - PIP_VIEWPORT_MARGIN;
    const y = 1080 - 180 - PIP_VIEWPORT_MARGIN;
    expect(clampPipPosition({ x, y }, 320, 180, viewport)).toEqual({ x, y });
  });
});

describe('getPipDefaultPosition', () => {
  it('우측 하단 corner — viewport - element - 16px', () => {
    expect(getPipDefaultPosition(320, 180, { width: 1920, height: 1080 })).toEqual({
      x: 1920 - 320 - 16,
      y: 1080 - 180 - 16,
    });
  });

  it('custom margin override', () => {
    expect(getPipDefaultPosition(320, 180, { width: 1920, height: 1080 }, 32)).toEqual({
      x: 1920 - 320 - 32,
      y: 1080 - 180 - 32,
    });
  });

  it('viewport보다 element가 크면 음수 좌표가 그대로 — 호출 측에서 clamp 필요', () => {
    // 의도된 동작: default placement는 corner 고정이고, 좁은 viewport는 clampPipPosition이 처리
    expect(getPipDefaultPosition(320, 180, { width: 200, height: 150 })).toEqual({
      x: 200 - 320 - 16,
      y: 150 - 180 - 16,
    });
  });
});

describe('exceedsDragThreshold', () => {
  it('두 축 모두 임계 미만이면 false (= 클릭으로 처리)', () => {
    expect(exceedsDragThreshold(0, 0)).toBe(false);
    expect(exceedsDragThreshold(3, 3)).toBe(false);
    expect(exceedsDragThreshold(-3, -3)).toBe(false);
  });

  it('한 축이라도 임계 이상이면 true (= 드래그)', () => {
    expect(exceedsDragThreshold(4, 0)).toBe(true);
    expect(exceedsDragThreshold(0, 4)).toBe(true);
    expect(exceedsDragThreshold(-5, 1)).toBe(true);
    expect(exceedsDragThreshold(1, -5)).toBe(true);
  });

  it('정확히 임계값(=4)은 드래그로 분류 (>=)', () => {
    expect(exceedsDragThreshold(PIP_DRAG_THRESHOLD, 0)).toBe(true);
    expect(exceedsDragThreshold(0, PIP_DRAG_THRESHOLD)).toBe(true);
  });

  it('custom threshold override', () => {
    expect(exceedsDragThreshold(5, 0, 10)).toBe(false);
    expect(exceedsDragThreshold(10, 0, 10)).toBe(true);
  });
});
