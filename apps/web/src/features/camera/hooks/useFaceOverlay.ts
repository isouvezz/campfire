'use client';

import { useEffect, useRef, useState } from 'react';
import { detectFace, ensureFaceDetector, isFaceDetectSupported } from '../lib/face-detect';
import {
  decideIntervalMs,
  reduceFaceOverlay,
  isFaceDetected,
  INITIAL_FACE_OVERLAY,
  type FaceOverlayState,
} from '../lib/face-detect-lib';

const DOWNSCALE_MAX = 256;

/**
 * videoEl의 본인 카메라에서 ~1s(적응형) 주기로 얼굴 검출 → 오버레이 상태 노출.
 * - loading: 검출 준비 전/미지원/로드실패 → 오버레이 숨김
 * - detected: 얼굴 있음 → 초록 박스+%
 * - absent: 연속 미검출(디바운스) → 빨강 미감지
 * 다운스케일 canvas로 추론, 첫 추론 시간으로 주기 백오프, 탭 숨김/비활성 시 정지.
 * enabled=false면 아무것도 안 함(저사양 토글 OFF).
 */
export function useFaceOverlay(videoEl: HTMLVideoElement | null, enabled: boolean): FaceOverlayState {
  const [state, setState] = useState<FaceOverlayState>(INITIAL_FACE_OVERLAY);
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    setState(INITIAL_FACE_OVERLAY);
    if (!enabled || !videoEl || !isFaceDetectSupported()) return;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let timer: ReturnType<typeof setTimeout> | null = null;
    let interval = 1000;

    async function tick() {
      if (cancelledRef.current) return;
      const v = videoEl;
      if (!ctx || !v || document.hidden || v.videoWidth === 0 || v.readyState < 2) {
        timer = setTimeout(() => void tick(), interval);
        return;
      }
      const scale = Math.min(1, DOWNSCALE_MAX / Math.max(v.videoWidth, v.videoHeight));
      const w = Math.round(v.videoWidth * scale);
      const h = Math.round(v.videoHeight * scale);
      canvas.width = w; canvas.height = h;
      ctx.drawImage(v, 0, 0, w, h);
      const t0 = performance.now();
      const result = await detectFace(canvas, w, h);
      interval = decideIntervalMs(performance.now() - t0);
      if (cancelledRef.current) return;
      // 임계값 미만(저신뢰 오탐, 예: 컵 0.32)은 미검출로 취급 — 캡쳐와 동일 기준.
      // 프레임 픽셀 크기를 함께 실어 보내 오버레이가 object-fit:cover 크롭을 보정하게 한다.
      const gated =
        isFaceDetected(result?.score) && result
          ? { ...result, frameW: v.videoWidth, frameH: v.videoHeight }
          : null;
      setState((prev) => reduceFaceOverlay(prev, gated));
      timer = setTimeout(() => void tick(), interval);
    }

    // 검출기 준비 확인 후에만 루프 시작. 미지원/로드실패면 loading(숨김) 유지 — 빨강 미감지 오표시 방지.
    void ensureFaceDetector().then((ready) => {
      if (cancelledRef.current || !ready) return;
      void tick();
    });

    return () => {
      cancelledRef.current = true;
      if (timer) clearTimeout(timer);
    };
  }, [videoEl, enabled]);

  return state;
}
