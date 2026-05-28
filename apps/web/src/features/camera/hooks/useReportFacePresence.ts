'use client';

import { useEffect } from 'react';
import { useCameraStore } from '../store';
import type { FaceOverlayStatus } from '../lib/face-detect-lib';

/**
 * useFaceOverlay 상태(detected/absent/loading)를 카메라 스토어 facePresent로 반영.
 * detected→true, absent→false, loading→null. 언마운트 시 null로 리셋(presence 구동 해제).
 * CameraPiP·VideoRoom PiPView가 useFaceOverlay 옆에서 호출.
 */
export function useReportFacePresence(status: FaceOverlayStatus): void {
  const setFacePresent = useCameraStore((s) => s.setFacePresent);
  useEffect(() => {
    setFacePresent(status === 'detected' ? true : status === 'absent' ? false : null);
  }, [status, setFacePresent]);
  useEffect(() => () => setFacePresent(null), [setFacePresent]);
}
