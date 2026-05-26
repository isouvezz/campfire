'use client';

import { useEffect } from 'react';
import { useLocalParticipant } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useCameraStore } from '../store';

/**
 * 강의/라운지 LiveKit Room 내부에 마운트. LocalParticipant의 카메라 track을
 * camera store의 captureStream에 push → 자동 캡쳐 trigger가 LiveKit 모드에서도
 * 동작 가능.
 *
 * spec: docs/superpowers/specs/2026-05-20-camera-captures.md
 */
export function RoomCameraSync() {
  const { localParticipant } = useLocalParticipant();
  const setCaptureStream = useCameraStore((s) => s.setCaptureStream);

  // camera-enable-request: CameraPromptModal의 "카메라 켜기" 버튼 → LiveKit 룸 내 카메라 ON
  useEffect(() => {
    function onEnable() { void localParticipant.setCameraEnabled(true); }
    window.addEventListener('camera-enable-request', onEnable);
    return () => window.removeEventListener('camera-enable-request', onEnable);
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
