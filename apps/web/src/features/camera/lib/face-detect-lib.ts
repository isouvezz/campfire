// 얼굴 검출 결과 가공·검증·적응형 주기 결정 — DOM/MediaPipe 비의존 순수 로직.

/** 정규화 박스(0~1). 캡쳐/표시/저장 공용. */
export interface FaceBox { x: number; y: number; w: number; h: number }
/** 검출 1건 결과. box는 "전체 카메라 프레임" 기준 정규화. frameW/frameH는 추론에 쓴
 *  프레임 픽셀 크기 — object-fit:cover 표시 보정(projectBoxToCover)에 필요. */
export interface FaceResult { score: number; box: FaceBox; frameW?: number; frameH?: number }

/** MediaPipe Detection의 최소 형태(테스트·래퍼 공용). */
export interface RawDetection {
  categories: { score: number }[];
  boundingBox: { originX: number; originY: number; width: number; height: number };
}

/** faceConfidence가 이 값 이상이면 "얼굴 감지됨"으로 본다.
 *  0.6: BlazeFace 실제 얼굴은 보통 0.7↑, 컵 등 비얼굴 오탐(예: 0.32)을 거르는 마진. */
export const FACE_DETECTED_THRESHOLD = 0.6;

function clamp01(n: number): number {
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

export function toNormalizedBox(
  raw: { originX: number; originY: number; width: number; height: number },
  srcW: number,
  srcH: number,
): FaceBox {
  if (srcW <= 0 || srcH <= 0) return { x: 0, y: 0, w: 0, h: 0 };
  const x = clamp01(raw.originX / srcW);
  const y = clamp01(raw.originY / srcH);
  return {
    x,
    y,
    w: clamp01(raw.width / srcW),
    h: clamp01(raw.height / srcH),
  };
}

/**
 * 전체 프레임 기준 정규화 박스를, object-fit:cover로 표시되는 컨테이너 기준 정규화 박스로 변환.
 * cover는 프레임을 컨테이너에 "채우고" 넘치는 쪽을 크롭하므로, 프레임 종횡비와 컨테이너 종횡비가
 * 다르면 보이는 영역이 프레임의 일부(중앙)뿐이다. 그만큼 좌표를 스케일·오프셋 보정한다.
 * mirrored면(전면 카메라 미러 표시) 컨테이너 좌표계에서 x를 좌우 반전.
 * 종횡비 정보가 없으면(frameAspect/containerAspect ≤ 0) 크롭 보정은 생략하고 미러만 적용.
 */
export function projectBoxToCover(
  box: FaceBox,
  frameAspect: number,
  containerAspect: number,
  mirrored: boolean,
): FaceBox {
  let { x, y } = box;
  const { w, h } = box;
  if (frameAspect > 0 && containerAspect > 0) {
    if (frameAspect > containerAspect) {
      // 프레임이 더 넓음 → 높이에 맞춰 채우고 좌우 크롭. 보이는 가로 비율 = container/frame.
      const visible = containerAspect / frameAspect;
      const offset = (1 - visible) / 2;
      x = (x - offset) / visible;
      return mirroredX({ x, y, w: w / visible, h }, mirrored);
    }
    // 프레임이 더 좁음(또는 같음) → 너비에 맞춰 채우고 상하 크롭. 보이는 세로 비율 = frame/container.
    const visible = frameAspect / containerAspect;
    const offset = (1 - visible) / 2;
    y = (y - offset) / visible;
    return mirroredX({ x, y, w, h: h / visible }, mirrored);
  }
  return mirroredX({ x, y, w, h }, mirrored);
}

function mirroredX(box: FaceBox, mirrored: boolean): FaceBox {
  return mirrored ? { ...box, x: 1 - box.x - box.w } : box;
}

export function pickPrimaryDetection<T extends RawDetection>(detections: T[]): T | null {
  let best: T | null = null;
  let bestScore = -1;
  for (const d of detections) {
    const s = d.categories[0]?.score ?? 0;
    if (s > bestScore) { bestScore = s; best = d; }
  }
  return best;
}

export function confidenceToPercent(score: number): number {
  return Math.round(clamp01(score) * 100);
}

export function isFaceDetected(score: number | null | undefined, threshold = FACE_DETECTED_THRESHOLD): boolean {
  return typeof score === 'number' && score >= threshold;
}

/** 업로드 라우트·표시 공용 faceBox 검증. 객체 또는 JSON 문자열 허용, 0~1 범위 강제. */
export function parseFaceBox(raw: unknown): FaceBox | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object') return null;
  const r = obj as Record<string, unknown>;
  const keys = ['x', 'y', 'w', 'h'] as const;
  const out = {} as FaceBox;
  for (const k of keys) {
    const v = r[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) return null;
    out[k] = v;
  }
  return out;
}

/** 적응형 주기: 첫 추론이 느리면(>80ms) 2s, 아니면 1s. */
export function decideIntervalMs(lastInferenceMs: number): number {
  return lastInferenceMs > 80 ? 2000 : 1000;
}

/** 실시간 오버레이 상태. loading=숨김(검출 준비/판정 전), detected=초록 박스+%, absent=빨강 미감지. */
export type FaceOverlayStatus = 'loading' | 'detected' | 'absent';
export interface FaceOverlayState {
  status: FaceOverlayStatus;
  face: FaceResult | null;
  /** 연속 미검출 틱 수(디바운스용). */
  misses: number;
}

/** 미검출이 이만큼 연속되면 absent(빨강)로 전환 — 순간적 미검출 깜빡임 방지. */
export const ABSENT_GRACE_TICKS = 3;

export const INITIAL_FACE_OVERLAY: FaceOverlayState = { status: 'loading', face: null, misses: 0 };

/**
 * 매 검출 틱 결과로 오버레이 상태를 전이.
 * - 검출 성공 → 즉시 detected(미스 리셋)
 * - 미검출 → 미스 누적; 임계 도달 시 absent, 그 전까지는 이전 표시 상태 유지(디바운스)
 */
export function reduceFaceOverlay(prev: FaceOverlayState, result: FaceResult | null): FaceOverlayState {
  if (result) return { status: 'detected', face: result, misses: 0 };
  const misses = prev.misses + 1;
  if (misses >= ABSENT_GRACE_TICKS) return { status: 'absent', face: null, misses };
  return { ...prev, misses };
}
