'use client';
import { useEffect } from 'react';
import { useRemoteParticipants, ParticipantTile } from '@livekit/components-react';
import { RemoteTrackPublication, Track, VideoQuality } from 'livekit-client';

/**
 * 조감 grid 모드 — 전체 참가자를 7열 그리드로 표시 (spec §8.3).
 * 렌더 시 모든 원격 카메라 publication을 subscribe로 전환.
 */
export function LoungeBirdseyeGrid() {
  const remoteParticipants = useRemoteParticipants({});

  // I3: Subscribe all remote camera tracks when in birdseye mode, unsubscribe on exit
  useEffect(() => {
    const pubs: RemoteTrackPublication[] = [];
    for (const participant of remoteParticipants) {
      const camPub = participant.getTrackPublication(Track.Source.Camera);
      if (camPub instanceof RemoteTrackPublication) {
        camPub.setSubscribed(true);
        camPub.setVideoQuality(VideoQuality.LOW);
        pubs.push(camPub);
      }
    }
    return () => {
      for (const pub of pubs) {
        try { pub.setSubscribed(false); } catch {}
      }
    };
  }, [remoteParticipants]);

  if (remoteParticipants.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        활동 중인 참가자 없음
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-3">
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}
      >
        {remoteParticipants.map((participant) => {
          const camPub = participant.getTrackPublication(Track.Source.Camera);
          if (!camPub) return null;
          const trackRef = {
            participant,
            publication: camPub,
            source: Track.Source.Camera,
          };
          return (
            <div
              key={participant.identity}
              className="aspect-video overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-zinc-700"
            >
              <ParticipantTile trackRef={trackRef} className="!h-full !w-full" />
            </div>
          );
        })}
      </div>
    </div>
  );
}
