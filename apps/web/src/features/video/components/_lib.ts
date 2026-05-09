// Pure helpers extracted from VideoRoom.tsx so handRaised attribute parsing,
// PiP position clamping, and PiP default placement can be unit-tested without
// React, LiveKit, or window globals.
//
// Why: VideoRoom는 1200+ 라인 컴포넌트라 인라인 유틸이 늘면 리뷰가 어렵고, PiP 좌표 보정과
// handRaised 속성 파싱은 boundary 케이스(빈 문자열, NaN timestamp, 음수 좌표, 작은 viewport)에서
// 사용자가 즉시 체감하는 버그(손 든 학생이 안 보이거나 PiP가 viewport 밖으로 사라짐)로 이어진다.
// 그래서 좌표/속성 변환은 _lib에 모아 boundary를 명시적으로 테스트한다.
import type { PipPosition } from '@/lib/media-settings';

export interface Viewport {
  width: number;
  height: number;
}

/** PiP 드래그 임계값(px) — 이 이하의 움직임은 클릭으로 처리해 우발적 미세 드래그를 차단. */
export const PIP_DRAG_THRESHOLD = 4;

/** PiP를 viewport 가장자리에서 띄울 기본 여백(px) — clamp/default 위치 모두 동일. */
export const PIP_VIEWPORT_MARGIN = 8;

/**
 * handRaised attribute(LiveKit participant attribute) → 손 든 상태 여부.
 *
 * - undefined / 빈 문자열 / 'false' 문자열 → false (손 안 든 상태)
 * - 그 외(timestamp string '1716000000000', 'true' 등) → true
 *
 * 'false' 리터럴을 별도로 거른 이유: attribute는 string-only라 unset 대신 'false'로
 * 명시적 종료 신호를 보내는 클라이언트가 있고, 이 경우도 손 안 든 상태로 취급한다.
 */
export function isHandRaised(value: string | undefined): boolean {
  return !!value && value !== 'false';
}

/**
 * 손 든 시점(ms) — 큐에서 오래된 순으로 정렬할 때 사용.
 *
 * - 손 안 든 상태 → +Infinity (정렬 시 가장 뒤)
 * - 'true' 같은 비-숫자 → 0 (가장 앞 — legacy client 안전망)
 * - 정상 숫자 timestamp → 그대로 반환
 *
 * +Infinity 사용은 손 안 든 참가자를 정렬 결과 끝에 모아두기 위함이고, 0은 timestamp가
 * 누락된 legacy client를 가장 먼저 처리하도록 보수적 우선순위를 준다.
 */
export function handRaisedAt(value: string | undefined): number {
  if (!isHandRaised(value)) return Number.POSITIVE_INFINITY;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * PiP 좌표를 viewport 안으로 보정 — 드래그 중·창 리사이즈 후 PiP가 viewport 밖으로
 * 사라지지 않도록 [margin, viewport - elementSize - margin] 범위로 clamp.
 *
 * `window` 의존을 제거하기 위해 viewport와 margin을 인자로 받는다 — 단위 테스트에서는 임의의
 * viewport 크기를 그대로 주입할 수 있다. element가 viewport보다 크면(저해상도/거대 PiP) clamp
 * 결과가 음수가 될 수 있는데, 그 경우 `margin`을 우선해 element 좌상단이 viewport 안에 남도록
 * 한다(아래 `Math.min(... , p.x)` → `Math.max(margin, ...)` 순서가 그 의미).
 */
export function clampPipPosition(
  p: PipPosition,
  elementWidth: number,
  elementHeight: number,
  viewport: Viewport,
  margin: number = PIP_VIEWPORT_MARGIN,
): PipPosition {
  return {
    x: Math.max(margin, Math.min(viewport.width - elementWidth - margin, p.x)),
    y: Math.max(margin, Math.min(viewport.height - elementHeight - margin, p.y)),
  };
}

/**
 * PiP 초기 위치 — 우측 하단 corner. 사용자 저장 위치가 없을 때만 사용.
 *
 * margin은 clamp의 기본 8px와 별개로, 첫 진입에서는 16px로 살짝 떨어뜨려 다른 UI 칩과의
 * 시각적 간격을 확보한다(기존 인라인 코드의 의도 그대로). 호출 측에서 override 가능.
 */
export function getPipDefaultPosition(
  elementWidth: number,
  elementHeight: number,
  viewport: Viewport,
  margin = 16,
): PipPosition {
  return {
    x: viewport.width - elementWidth - margin,
    y: viewport.height - elementHeight - margin,
  };
}

/**
 * 드래그 임계값 도달 여부 — 시작 좌표로부터의 (dx, dy) 절대값이 임계 이상이면 true.
 *
 * onPointerMove 안에서 `Math.abs(dx) < THRESHOLD && Math.abs(dy) < THRESHOLD`로 두 번 평가하던
 * 인라인을 헬퍼로 모은다 — '클릭 vs 드래그' 판정의 단일 source.
 */
export function exceedsDragThreshold(dx: number, dy: number, threshold: number = PIP_DRAG_THRESHOLD): boolean {
  return Math.abs(dx) >= threshold || Math.abs(dy) >= threshold;
}
