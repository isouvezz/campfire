'use client';

import { useEffect, useRef, useState } from 'react';
import { useCameraStore } from '../store';
import { useFaceOverlay } from './useFaceOverlay';
import { useReportFacePresence } from './useReportFacePresence';
import { getMediaSettings } from '@/lib/media-settings';
import type { FaceOverlayState } from '../lib/face-detect-lib';

/**
 * 본인 카메라(captureStream)에 바인딩한 오프스크린 video로 얼굴 검출 1회 실행 → 상태 반환 + presence 리포트.
 * 화면 타일 위치/개수와 무관하게 검출기를 단일화(중복 방지). FullRoomBody에서 호출.
 * '얼굴 표시' 토글 OFF 또는 카메라 OFF면 검출 안 함(loading).
 */
export function useLocalFaceDetection(): FaceOverlayState {
  const captureStream = useCameraStore((s) => s.captureStream);
  const [overlayEnabled] = useState(() => getMediaSettings().faceOverlayEnabled !== false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  if (videoRef.current === null && typeof document !== 'undefined') {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    videoRef.current = v;
  }

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.srcObject = captureStream;
    if (captureStream) void v.play().catch(() => {});
    return () => {
      v.pause();
      v.srcObject = null;
    };
  }, [captureStream]);

  const faceState = useFaceOverlay(videoRef.current, overlayEnabled && !!captureStream);
  useReportFacePresence(faceState.status);
  return faceState;
}
