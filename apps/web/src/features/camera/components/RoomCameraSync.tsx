'use client';

import { useEffect } from 'react';
import { useLocalParticipant } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useCameraStore } from '../store';
import { shouldRetryCameraError, isPermissionError } from '../camera-enable';

/**
 * 강의/라운지 LiveKit Room 내부에 마운트. LocalParticipant의 카메라 track을
 * camera store의 captureStream에 push → 자동 캡쳐 trigger가 LiveKit 모드에서도
 * 동작 가능.
 *
 * spec: docs/superpowers/specs/2026-05-20-camera-captures.md
 */
export function RoomCameraSync({ classId }: { classId?: string }) {
  const { localParticipant } = useLocalParticipant();
  const setCaptureStream = useCameraStore((s) => s.setCaptureStream);
  const setCaptureClassId = useCameraStore((s) => s.setCaptureClassId);

  // 캡쳐 귀속 클래스 stamp — 이 룸이 마운트된 동안 캡쳐는 쿠키/라우트 대신 이 방의 실제 클래스로 귀속.
  // (화상채널을 켠 채 다른 클래스를 봐도 캡쳐가 화상채널 클래스로 정확히 귀속되게.)
  useEffect(() => {
    if (classId) setCaptureClassId(classId);
    return () => setCaptureClassId(null);
  }, [classId, setCaptureClassId]);

  // camera-enable-request: CameraPromptModal의 "카메라 켜기" 버튼 → LiveKit 룸 내 카메라 ON
  useEffect(() => {
    function onEnable() { void localParticipant.setCameraEnabled(true); }
    window.addEventListener('camera-enable-request', onEnable);
    return () => window.removeEventListener('camera-enable-request', onEnable);
  }, [localParticipant]);

  // 룸 입장 시 userEnabled intent가 ON이면 카메라 자동 송출.
  // 장치 핸드오프 경합 대비 300ms 지연 후 1회 재시도(NotReadableError/AbortError).
  // 권한 거부(NotAllowedError/SecurityError)는 intent를 OFF로 돌려 무한 재시도 방지.
  useEffect(() => {
    if (!useCameraStore.getState().userEnabled) return;

    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const HANDOFF_DELAY_MS = 300;
    const RETRY_DELAY_MS = 400;

    async function tryEnable(isRetry: boolean) {
      if (cancelled) return;
      if (localParticipant.isCameraEnabled) return; // 이미 송출 중이면 중복 호출 회피(멱등)
      try {
        await localParticipant.setCameraEnabled(true);
      } catch (err) {
        if (cancelled) return;
        if (isPermissionError(err)) {
          useCameraStore.getState().setUserEnabled(false);
          return;
        }
        if (!isRetry && shouldRetryCameraError(err)) {
          const t = setTimeout(() => void tryEnable(true), RETRY_DELAY_MS);
          timers.push(t);
          return;
        }
        // 자동 송출은 백그라운드 동작 — 장치 일시 점유 등 잔여 실패는 warn으로만(에러 표면화 X), intent는 유지.
        console.warn('[RoomCameraSync] 카메라 자동 ON 보류 (intent 유지):', err);
      }
    }

    const t = setTimeout(() => void tryEnable(false), HANDOFF_DELAY_MS);
    timers.push(t);

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [localParticipant]);

  useEffect(() => {
    function sync() {
      const camPub = localParticipant.getTrackPublication(Track.Source.Camera);
      const mst = camPub?.track?.mediaStreamTrack;
      if (mst && !camPub?.isMuted) {
        setCaptureStream(new MediaStream([mst]));
      } else {
        setCaptureStream(null);
      }
    }
    sync();
    // 본인 카메라 켜기/끄기는 local* 이벤트로 발생(원격만 trackPublished/Unpublished).
    // local* 미구독 시 본인이 룸 카메라를 켜도 captureStream이 갱신되지 않아
    // 캡쳐가 누락되고 "카메라를 켜 주세요" 모달이 잘못 뜬다.
    localParticipant.on('trackPublished', sync);
    localParticipant.on('trackUnpublished', sync);
    localParticipant.on('trackMuted', sync);
    localParticipant.on('trackUnmuted', sync);
    localParticipant.on('localTrackPublished', sync);
    localParticipant.on('localTrackUnpublished', sync);
    return () => {
      localParticipant.off('trackPublished', sync);
      localParticipant.off('trackUnpublished', sync);
      localParticipant.off('trackMuted', sync);
      localParticipant.off('trackUnmuted', sync);
      localParticipant.off('localTrackPublished', sync);
      localParticipant.off('localTrackUnpublished', sync);
      setCaptureStream(null);
    };
  }, [localParticipant, setCaptureStream]);

  return null;
}
