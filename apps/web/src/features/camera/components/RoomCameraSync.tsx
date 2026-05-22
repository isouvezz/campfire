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
    localParticipant.on('trackPublished', sync);
    localParticipant.on('trackUnpublished', sync);
    localParticipant.on('trackMuted', sync);
    localParticipant.on('trackUnmuted', sync);

    // 룸 밖(AppShell)의 카메라 넛지가 "카메라 켜기"를 누르면 이 브릿지로 LiveKit 카메라 ON.
    function turnOn() { void localParticipant.setCameraEnabled(true); }
    window.addEventListener('campfire:turn-camera-on', turnOn);

    return () => {
      localParticipant.off('trackPublished', sync);
      localParticipant.off('trackUnpublished', sync);
      localParticipant.off('trackMuted', sync);
      localParticipant.off('trackUnmuted', sync);
      window.removeEventListener('campfire:turn-camera-on', turnOn);
      setCaptureStream(null);
    };
  }, [localParticipant, setCaptureStream]);

  return null;
}
