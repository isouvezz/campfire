'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LocalTrackPublication,
  RemoteTrackPublication,
  Track,
  type TrackPublication,
} from 'livekit-client';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import { distance, shouldHear, type Vec2 } from '../lib/geometry';
import type { TrackPosition } from './useTrackPositions';

const AREA_LISTEN_CAP = 12;

interface AreaListenBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface Props {
  trackPositions: TrackPosition[];
  myPosition: Vec2;
  audioContext: AudioContext;
  isMobile: boolean;
  /** T4: when set, bypass hysteresis and subscribe only to participants inside this box (max 12) */
  areaListenBox?: AreaListenBox | null;
}

/**
 * 거리 기반 spatial audio. desktop은 PannerNode, mobile은 GainNode fallback.
 * setSubscribed로 selective subscription — hysteresis로 toggle bounce 방지.
 * T4: areaListenBox가 set되면 거리 기반 로직 무시, 박스 안 최대 12명만 subscribe.
 */
export function SpatialAudioController({
  trackPositions,
  myPosition,
  audioContext,
  isMobile,
  areaListenBox,
}: Props) {
  // F4: key by identity (trackSid is empty until subscribed, defeating area listen for un-subscribed tracks)
  const areaSubscribedIds = useMemo(() => {
    if (!areaListenBox) return null;
    const result = new Set<string>();
    for (const tp of trackPositions) {
      if (result.size >= AREA_LISTEN_CAP) break;
      const { x, y } = tp.position;
      if (
        x >= areaListenBox.minX && x <= areaListenBox.maxX &&
        y >= areaListenBox.minY && y <= areaListenBox.maxY
      ) {
        result.add(tp.identity);
      }
    }
    return result;
  }, [areaListenBox, trackPositions]);

  return (
    <>
      {trackPositions.map((tp) => (
        <SpatialPlayback
          key={tp.trackPublication.trackSid || tp.identity}
          trackPublication={tp.trackPublication}
          remotePosition={tp.position}
          myPosition={myPosition}
          audioContext={audioContext}
          isMobile={isMobile}
          areaForceSubscribe={areaSubscribedIds !== null ? (areaSubscribedIds.has(tp.identity) ? 'subscribe' : 'unsubscribe') : null}
        />
      ))}
    </>
  );
}

interface PlaybackProps {
  trackPublication: TrackPublication;
  remotePosition: Vec2;
  myPosition: Vec2;
  audioContext: AudioContext;
  isMobile: boolean;
  /** T4: null = normal mode; 'subscribe' = force on; 'unsubscribe' = force off */
  areaForceSubscribe: 'subscribe' | 'unsubscribe' | null;
}

function SpatialPlayback({
  trackPublication,
  remotePosition,
  myPosition,
  audioContext,
  isMobile,
  areaForceSubscribe,
}: PlaybackProps) {
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const sourceNode = useRef<MediaStreamAudioSourceNode | null>(null);
  const panner = useRef<PannerNode | null>(null);
  const gain = useRef<GainNode | null>(null);
  const wasHearingRef = useRef(false);

  const mx = myPosition.x, my = myPosition.y, rx = remotePosition.x, ry = remotePosition.y;
  const dist = useMemo(
    () => distance({ x: mx, y: my }, { x: rx, y: ry }),
    [mx, my, rx, ry],
  );

  const normalHearable = shouldHear(
    dist,
    wasHearingRef.current,
    SPATIAL_DEFAULTS.hysteresisIn,
    SPATIAL_DEFAULTS.hysteresisOut,
  );

  const hearable = areaForceSubscribe !== null
    ? areaForceSubscribe === 'subscribe'
    : normalHearable;

  wasHearingRef.current = hearable;

  const pendingToggle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastToggleAt = useRef(0);

  useEffect(() => {
    if (!(trackPublication instanceof RemoteTrackPublication)) return;

    const apply = () => {
      trackPublication.setSubscribed(hearable);
      lastToggleAt.current = performance.now();
      pendingToggle.current = null;
    };

    const now = performance.now();
    const sinceLast = now - lastToggleAt.current;
    if (pendingToggle.current !== null) {
      clearTimeout(pendingToggle.current);
      pendingToggle.current = null;
    }
    if (sinceLast >= 500) {
      apply();
    } else {
      pendingToggle.current = setTimeout(apply, 500 - sinceLast);
    }

    return () => {
      if (pendingToggle.current !== null) {
        clearTimeout(pendingToggle.current);
        pendingToggle.current = null;
      }
      if (trackPublication instanceof RemoteTrackPublication) {
        try { trackPublication.setSubscribed(false); } catch {}
      }
    };
  }, [hearable, trackPublication]);

  const cleanup = useCallback(() => {
    panner.current?.disconnect();
    panner.current = null;
    gain.current?.disconnect();
    gain.current = null;
    sourceNode.current?.disconnect();
    sourceNode.current = null;
  }, []);

  const mediaStream = useMediaStream(trackPublication);

  useEffect(() => {
    cleanup();
    if (!hearable || !mediaStream || mediaStream.getAudioTracks().length === 0)
      return;

    sourceNode.current = audioContext.createMediaStreamSource(mediaStream);

    // T4: When area listen is active, route through full-gain GainNode (skip Panner attenuation)
    if (isMobile || areaForceSubscribe === 'subscribe') {
      gain.current = audioContext.createGain();
      gain.current.gain.value = 1;
      sourceNode.current.connect(gain.current).connect(audioContext.destination);
    } else {
      panner.current = audioContext.createPanner();
      const p = panner.current;
      p.coneOuterAngle = 360;
      p.coneInnerAngle = 360;
      p.coneOuterGain = 1;
      p.refDistance = SPATIAL_DEFAULTS.panner.refDistance;
      p.maxDistance = SPATIAL_DEFAULTS.panner.maxDistance;
      p.rolloffFactor = SPATIAL_DEFAULTS.panner.rolloffFactor;
      p.distanceModel = SPATIAL_DEFAULTS.panner.distanceModel;
      p.positionX.setValueAtTime(remotePosition.x - myPosition.x, 0);
      p.positionY.setValueAtTime(0, 0);
      p.positionZ.setValueAtTime(remotePosition.y - myPosition.y, 0);
      sourceNode.current.connect(panner.current).connect(audioContext.destination);

      if (audioEl.current) {
        audioEl.current.srcObject = mediaStream;
        audioEl.current.muted = true;
        audioEl.current.play().catch(() => {});
      }
    }

    return cleanup;
  }, [hearable, mediaStream, audioContext, isMobile, areaForceSubscribe, cleanup]);

  useEffect(() => {
    // Skip panner/gain updates when area listen is active (full gain, no attenuation)
    if (areaForceSubscribe !== null) return;

    if (isMobile) {
      const g = gain.current;
      if (!g) return;
      const d = distance(myPosition, remotePosition);
      const { fullVolumeBelow, fadeEnd } = SPATIAL_DEFAULTS.mobileGain;
      let target = 0;
      if (d <= fullVolumeBelow) {
        target = 1;
      } else if (d >= fadeEnd) {
        target = 0;
      } else {
        target = 1 - (d - fullVolumeBelow) / (fadeEnd - fullVolumeBelow);
      }
      g.gain.setTargetAtTime(target, audioContext.currentTime, 0.1);
    } else {
      const p = panner.current;
      if (!p) return;
      p.positionX.setTargetAtTime(
        remotePosition.x - myPosition.x,
        audioContext.currentTime,
        0.05,
      );
      p.positionZ.setTargetAtTime(
        remotePosition.y - myPosition.y,
        audioContext.currentTime,
        0.05,
      );
    }
  }, [
    myPosition.x,
    myPosition.y,
    remotePosition.x,
    remotePosition.y,
    isMobile,
    audioContext,
    areaForceSubscribe,
  ]);

  return <audio ref={audioEl} muted hidden />;
}

function useMediaStream(trackPublication: TrackPublication): MediaStream | null {
  const [stream, setStream] = useState<MediaStream | null>(null);

  useEffect(() => {
    function refresh() {
      const track = trackPublication.track;
      if (!track || track.kind !== Track.Kind.Audio) {
        setStream(null);
        return;
      }
      const ms = track.mediaStream;
      if (!ms || ms.getAudioTracks().length === 0) {
        if (trackPublication instanceof LocalTrackPublication) {
          setStream(new MediaStream([track.mediaStreamTrack]));
        } else {
          setStream(null);
        }
        return;
      }
      setStream(ms);
    }

    refresh();

    const onSub = () => refresh();
    trackPublication.on('subscribed', onSub);
    trackPublication.on('unsubscribed', onSub);

    return () => {
      trackPublication.off('subscribed', onSub);
      trackPublication.off('unsubscribed', onSub);
    };
  }, [trackPublication]);

  return stream;
}
