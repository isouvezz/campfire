'use client';

import {
  toNormalizedBox,
  pickPrimaryDetection,
  type FaceResult,
  type RawDetection,
} from './face-detect-lib';

const MODEL_BASE = '/models/face-detector';

type Detector = { detect(input: HTMLCanvasElement | HTMLImageElement | ImageBitmap): { detections: RawDetection[] } };

let detectorPromise: Promise<Detector | null> | null = null;

export function isFaceDetectSupported(): boolean {
  return typeof window !== 'undefined' && typeof WebAssembly === 'object';
}

async function loadDetector(): Promise<Detector | null> {
  if (!isFaceDetectSupported()) return null;
  try {
    const { FaceDetector, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const vision = await FilesetResolver.forVisionTasks(`${MODEL_BASE}/wasm`);
    const detector = await FaceDetector.createFromOptions(vision, {
      // CPU(XNNPACK) delegate — GPU delegate는 일부 Android WebView에서 (특히 LiveKit 영상과
      // GPU 컨텍스트 경합 시) 부정확한 박스를 내놓아 얼굴 영역을 엉뚱하게 잡았다. BlazeFace
      // short-range는 ~1초 주기로만 도는 초경량 모델이라 CPU로도 체감 성능 차이가 없고,
      // 결과가 모든 플랫폼에서 안정적이다.
      baseOptions: { modelAssetPath: `${MODEL_BASE}/blaze_face_short_range.tflite`, delegate: 'CPU' },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.3,
    });
    return detector as unknown as Detector;
  } catch (err) {
    console.warn('[face-detect] detector load failed', err);
    return null;
  }
}

/**
 * 검출기를 lazy 로드하고 준비 여부를 반환. 미지원·로드실패면 false.
 * 훅이 "검출 가능"과 "얼굴 없음"을 구분하기 위해 사용(미지원이면 빨강 미감지를 띄우지 않음).
 */
export async function ensureFaceDetector(): Promise<boolean> {
  if (!isFaceDetectSupported()) return false;
  if (!detectorPromise) detectorPromise = loadDetector();
  return (await detectorPromise) !== null;
}

/**
 * canvas/image에서 얼굴 1개(최고 점수)를 검출. 정규화 박스 반환.
 * 미지원·로드실패·미검출이면 null (절대 throw 안 함).
 */
export async function detectFace(
  source: HTMLCanvasElement | HTMLImageElement | ImageBitmap,
  srcW: number,
  srcH: number,
): Promise<FaceResult | null> {
  try {
    if (!detectorPromise) detectorPromise = loadDetector();
    const detector = await detectorPromise;
    if (!detector) return null;
    const res = detector.detect(source);
    const primary = pickPrimaryDetection(res.detections ?? []);
    if (!primary) return null;
    return {
      score: primary.categories[0]?.score ?? 0,
      box: toNormalizedBox(primary.boundingBox, srcW, srcH),
    };
  } catch (err) {
    console.warn('[face-detect] detect failed', err);
    return null;
  }
}
