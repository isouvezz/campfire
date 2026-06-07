'use client';

import { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ParticipantTile, useLocalParticipant, useRemoteParticipants, useSpeakingParticipants, useTracks } from '@livekit/components-react';
import { LocalFaceContext } from '@/features/camera/face-overlay-context';
import { FaceOverlay } from '@/features/camera/components/FaceOverlay';
import { Track, ParticipantEvent } from 'livekit-client';
import type { LocalParticipant, Participant, RemoteParticipant } from 'livekit-client';

/**
 * focus 모드 우측 사이드 패널 — 전체 참가자를 우선순위 순으로 표시.
 *
 * 표시 대상 (dedupe + 정렬):
 *   1. 본인 (항상 첫 번째)
 *   2. 화면공유 publish 중인 사람들 (본인 제외)
 *   3. 최근 5초 발화한 사람들 (본인 제외)
 *   4. 나머지 모든 원격 참가자 (silent 포함)
 *
 * 각 row:
 *   - 카메라 publication 있고 not muted → ParticipantTile
 *   - 그 외 → skeleton (avatar + 이름)
 *
 * focus 무관 — focus와 사이드 둘 다 같은 사람 표시 OK.
 */
const RECENT_SPEAKER_WINDOW_MS = 5_000;

export function FocusedAside() {
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants({});
  const speakingNow = useSpeakingParticipants();
  const screenShareTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }]);

  const localId = localParticipant?.identity ?? null;

  // 최근 발화자 stable list — speakingNow는 실시간이라 발화 멈춤 즉시 빠짐.
  // 발화한 사람의 마지막 시각 저장 + 5초 안 발화 사람만 노출.
  const recentSpeakers = useRecentSpeakers(speakingNow);

  // 매 render마다 Map/Set 할당 대신 useMemo로 안정화 — 50명 강의에서 GC pressure 완화.
  // 의존성: 참가자 identity 집합 + screenShare identity + speaker identity 변경 시만 재계산.
  const remoteIdsKey = remoteParticipants.map((p) => p.identity).sort().join(',');
  const shareIdsKey = screenShareTracks.map((t) => t.participant.identity).sort().join(',');
  const speakerIdsKey = recentSpeakers.slice().sort().join(',');

  const ordered = useMemo<(LocalParticipant | RemoteParticipant)[]>(() => {
    const participants = new Map<string, LocalParticipant | RemoteParticipant>();
    if (localParticipant) participants.set(localParticipant.identity, localParticipant);
    for (const p of remoteParticipants) participants.set(p.identity, p);

    const seen = new Set<string>();
    const arr: (LocalParticipant | RemoteParticipant)[] = [];

    if (localId) {
      const p = participants.get(localId);
      if (p) { arr.push(p); seen.add(localId); }
    }
    for (const t of screenShareTracks) {
      const id = t.participant.identity;
      if (seen.has(id)) continue;
      const p = participants.get(id);
      if (!p) continue;
      arr.push(p); seen.add(id);
    }
    for (const id of recentSpeakers) {
      if (seen.has(id)) continue;
      const p = participants.get(id);
      if (!p) continue;
      arr.push(p); seen.add(id);
    }
    // 4순위: 나머지 모든 원격 참가자 (silent 포함) — Zoom/Meet처럼 전원 표시
    for (const p of remoteParticipants) {
      if (seen.has(p.identity)) continue;
      arr.push(p); seen.add(p.identity);
    }
    return arr;
  }, [localId, remoteIdsKey, shareIdsKey, speakerIdsKey, localParticipant, remoteParticipants, screenShareTracks, recentSpeakers]);

  if (ordered.length === 0) return null;

  return (
    // 모바일: 하단 가로 썸네일 스트립(가로 스크롤). 데스크탑: 우측 180px 세로 사이드바.
    // 모바일에서 세로 사이드바(180px)는 화면 폭 절반을 잡아먹어 포커스 영상이 쪼그라들었음.
    // 모바일 가로 스트립: 명시적 w-full + min-w-0로 폭을 컨테이너에 가둔다. 미설정 시 일부
    // 엔진(특히 Android WebView)에서 flex item의 min-width:auto가 콘텐츠 min-content로
    // 해석돼, 참가자가 많아지면 aside가 콘텐츠 폭만큼 늘어나며 overflow-x-auto 스크롤이 깨졌다.
    <aside className="w-full min-w-0 shrink-0 overflow-hidden sm:w-[180px] sm:overflow-y-auto sm:overflow-x-hidden">
      <div className="flex flex-row gap-2 overflow-x-auto p-1 min-w-0 sm:flex-col sm:overflow-x-visible">
        {ordered.map((p) => (
          <div key={p.identity} className="h-20 w-28 shrink-0 sm:h-auto sm:w-auto">
            <Tile participant={p} />
          </div>
        ))}
      </div>
    </aside>
  );
}

/**
 * 발화자 stable list — 마지막 발화 시각 저장 후 5초 윈도우 안 발화한 사람 유지.
 *
 * 렌더 본문에서 ref 변경/배열 계산하면 React purity 위반 + concurrent rendering 시
 * 중복 mutation. 모든 ref mutation 은 effect 로 옮기고, active 배열은 useMemo 로
 * tick/speakingNow 변경 시에만 재계산.
 */
function useRecentSpeakers(speakingNow: Participant[]): string[] {
  const lastSeenRef = useRef<Map<string, number>>(new Map());
  const [tick, setTick] = useState(0);

  // 현재 발화자 timestamp 갱신은 effect 안에서. (commit 시점에만 실행)
  useEffect(() => {
    if (speakingNow.length === 0) return;
    const now = Date.now();
    for (const p of speakingNow) {
      lastSeenRef.current.set(p.identity, now);
    }
    // commit 후 active 목록 재계산 트리거
    setTick((t) => t + 1);
  }, [speakingNow]);

  // 만료 timer — 5초 윈도우 끝나면 만료 항목 prune 후 re-render
  useEffect(() => {
    if (lastSeenRef.current.size === 0) return;
    const oldest = Math.min(...lastSeenRef.current.values());
    const expireIn = RECENT_SPEAKER_WINDOW_MS - (Date.now() - oldest);
    const handle = setTimeout(() => {
      // committed side-effect: stale entries prune (useMemo 에서 하면 Concurrent 재실행 시 부분 삭제 발생)
      const cutoff = Date.now() - RECENT_SPEAKER_WINDOW_MS;
      for (const [id, t] of lastSeenRef.current) {
        if (t < cutoff) lastSeenRef.current.delete(id);
      }
      setTick((t) => t + 1);
    }, Math.max(100, expireIn));
    return () => clearTimeout(handle);
  }, [tick]);

  // 활성 발화자 추출 — READ-ONLY (mutation 금지, 부수효과 없이 순수 계산)
  return useMemo(() => {
    const cutoff = Date.now() - RECENT_SPEAKER_WINDOW_MS;
    const active: string[] = [];
    for (const [id, t] of lastSeenRef.current) {
      if (t >= cutoff) active.push(id);
    }
    return active;
    // tick 만 의존 — speakingNow effect 가 tick 증가시키므로 추가 deps 불필요.
  }, [tick]);
}

const TILE_TRACK_EVENTS: ParticipantEvent[] = [
  ParticipantEvent.TrackPublished,
  ParticipantEvent.TrackUnpublished,
  ParticipantEvent.TrackMuted,
  ParticipantEvent.TrackUnmuted,
  ParticipantEvent.LocalTrackPublished,
  ParticipantEvent.LocalTrackUnpublished,
];

const Tile = memo(function Tile({ participant }: { participant: LocalParticipant | RemoteParticipant }) {
  // LiveKit은 participant 객체를 in-place 변경하므로(reference 불변) memo만으론 카메라 토글이
  // 반영되지 않는다. 트랙 publish/mute 이벤트를 직접 구독해 이 Tile을 강제 re-render.
  const [, bump] = useState(0);
  useEffect(() => {
    const onChange = () => bump((t) => t + 1);
    for (const evt of TILE_TRACK_EVENTS) {
      (participant.on as (e: ParticipantEvent, fn: () => void) => Participant)(evt, onChange);
    }
    return () => {
      for (const evt of TILE_TRACK_EVENTS) {
        (participant.off as (e: ParticipantEvent, fn: () => void) => Participant)(evt, onChange);
      }
    };
  }, [participant]);

  const localFace = useContext(LocalFaceContext);
  const camPub = participant.getTrackPublication(Track.Source.Camera);
  const cameraOn = camPub !== undefined && !camPub.isMuted;
  const name = participant.name || participant.identity;
  const initial = name.charAt(0) || '?';

  if (cameraOn && camPub) {
    return (
      // 본인 카메라는 셀카처럼 좌우반전(미러) — 강의 본인 타일·CameraPiP과 동일. 상대는 미러 안 함.
      <div className={`relative h-full w-full sm:h-auto sm:aspect-video shrink-0 overflow-hidden rounded-lg bg-zinc-900 [&_.lk-participant-metadata]:!text-[11px] [&_.lk-participant-name]:!text-[11px] [&_.lk-participant-tile]:!h-full [&_.lk-participant-tile]:!w-full [&_video]:!h-full [&_video]:!w-full [&_video]:!object-cover ${participant.isLocal ? '[&_video]:-scale-x-100' : ''}`}>
        <ParticipantTile trackRef={{ participant, publication: camPub, source: Track.Source.Camera }} />
        {participant.isLocal && localFace && <FaceOverlay state={localFace} variant="dot" mirrored />}
      </div>
    );
  }

  // skeleton — 카메라 OFF 또는 publication 없음
  return (
    <div className="flex h-full w-full sm:h-auto sm:aspect-video shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-zinc-900 text-xs text-zinc-400">
      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-700 text-base font-bold text-zinc-300">
        {initial}
      </div>
      <span className="truncate max-w-full px-2 text-[11px]">{name}</span>
    </div>
  );
});
