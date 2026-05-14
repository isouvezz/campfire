'use client';
import { useMemo } from 'react';
import { useTracks } from '@livekit/components-react';
import { Track, type TrackPublication } from 'livekit-client';

export interface TrackPosition {
  trackPublication: TrackPublication;
  identity: string;
  position: { x: number; y: number };
}

/**
 * remote audio/video tracks + 외부에서 받은 position map → TrackPosition[].
 * SpatialAudioController·NearbyVideoPanel에서 공통 사용.
 */
export function useTrackPositions(
  positions: Map<string, { x: number; y: number }>,
  source: Track.Source,
): TrackPosition[] {
  const tracks = useTracks([source], { onlySubscribed: false });
  return useMemo(() => {
    return tracks
      .map((t) => {
        const identity = t.participant.identity;
        const position = positions.get(identity);
        if (!position) return null;
        return { trackPublication: t.publication, identity, position };
      })
      .filter((x): x is TrackPosition => x !== null);
  }, [tracks, positions]);
}
